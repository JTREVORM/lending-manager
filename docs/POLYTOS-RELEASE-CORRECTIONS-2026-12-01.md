# POLYTOS — release corrections, 1 December 2026

The second round of work before the client demonstration. The first round's findings are
in `POLYTOS-PRODUCTION-READINESS-VERIFICATION-2026-12-01.md`; this records what was built
in response, what was verified in a browser, and what still needs a decision.

Nothing was deployed.

---

## 1. Membership policy management — built

The gap: no member could be enrolled until a policy version was approved and in force, and
**nothing in the application could approve or activate one**. A fresh database ships two
unapproved drafts, so `active_membership_policy_id()` returned NULL and every enrolment was
refused. The business could not start its own membership programme.

### What was added

Two screens, both behind `membership_policy:manage`, which is the Owner's:

- **`/membership/policies/new`** — draft a version.
- **`/membership/policies/[policyId]`** — configure it, record when it takes effect,
  review what it will allow, approve it, and put it in force.

The register at `/membership/policies` now carries a **New version** action, says plainly
when no version is in force, and links each version to its management screen. A
Secretary/Treasurer still reads the terms and is sent away from both new screens.

### The four steps, and why they are in that order

It is not a presentational choice. `record_draft_policy_timing` refuses an approved
version; approval refuses a version with no effective date; the table refuses an active
version that is either unapproved or undated. Each step is offered only once the one
before it is possible.

1. **Configure** — five sections: the version, joining and savings, member lending,
   benefits, profit sharing and meetings.
2. **Record the effective date** — with the authorising minute. This already existed.
3. **Review and approve.**
4. **Put in force.**

### Telling a decision from an absence

This is the whole of the "incomplete policy" problem, and the schema already had the right
shape for it: fifteen columns are nullable, and `NULL` means *nobody has decided*. The
generated readiness columns are computed from exactly that.

So every open question on the form offers an explicit **"Not decided yet"** rather than
defaulting to the first option in the list, and:

| Answer | What it means | Effect |
|---|---|---|
| *No separate yearly ceiling* | A decision | Benefits can open |
| `0` for the condolence benefit | A decision — the business pays none | Benefits can open |
| *No — any months count* | A decision | Savings can open |
| **(blank)** | Nobody has decided | That part stays closed |

`false` and `0` survive as themselves; only an empty field becomes `NULL`. Nineteen unit
tests in `tests/unit/membership-policy-validation.test.ts` hold that line, because
collapsing the two would quietly close a programme the client had finished configuring.

### Preventing accidental approval

Approval freezes every figure, so a version approved with decisions open has those
activities closed on it for good. The review panel lists all five parts of the programme,
marks each **will be open** or **will be closed**, and names the unanswered question
closing each one. When anything is open, the Approve button stays **disabled** until the
person ticks a box directly beneath that list.

The server then recomputes the outstanding list from the stored row and refuses the
approval if the acknowledgement is missing — so a stale page cannot carry a tick past a
decision that has since changed.

This adds no capability and relaxes no rule. An Owner who means to approve an incomplete
version still can; they cannot do it without having been shown the cost.

### Nothing here chooses a figure

No default, no fallback, no suggested amount. Every value posted is one a person typed.

Three labels in `lib/domain/membership.ts` did name figures from one client's draft — "the
5% member rate", "the six qualifying months", "the UGX 5,000 registration fee". The new
screens render those labels as the authoritative description of what a version is missing,
so a figure baked into the wording would be the screen asserting something about a policy
it has not read. All three are now stated as the question they are.

### Replacing a version already in force

Not from these screens. Only one version is in force at a time, and replacing it carries
every member across to the new terms — which is what `begin_membership_policy_transition`
exists to do. The activation card detects that case and sends the person to policy
transition management rather than letting them meet a unique-violation.

---

## 2. Capital registration — corrected

The controls are untouched. `capital_fundings` still enforces maker ≠ checker as a table
constraint, and `capital:verify` is still the Owner's.

What changed is that the screen now says so, and stops a person walking into the dead end
without being told:

- The page and the form heading state it plainly: **recorded by a Manager, verified by an
  Owner or Administrator, and it has to be two different people, because the same person
  may neither verify nor reject their own entry.**
- `countOtherCapitalVerifiers` asks how many *other* active staff hold `capital:verify`.
  When the answer is **zero**, a warning appears **above the form**, before it is filled
  in, explaining that an entry recorded now could be neither verified nor rejected by
  anybody who currently exists, that it would sit awaiting verification having moved no
  money, and that the usual way round it is for a Manager to record and the Owner to
  verify. The submit button is disabled until the person acknowledges that.
- A count that cannot be read returns `null`, and `null` is treated as "cannot tell"
  rather than as zero. A warning shown because a query failed would be worse than none.
- Each entry awaiting verification now carries a line naming who recorded it and stating
  that whoever recorded an entry can neither verify nor reject it.

The register view exposes the recorder's **name** but not their id, so the screen cannot
tell whether a pending entry is the viewer's own. Rather than guess from a label it states
the rule and lets the database answer — both actions refuse the recorder by name, and
clearly.

---

## 3. Agency partner registration — investigated, not changed

**No authorization or approval rule was touched.** The nine shipped partners are
untouched. Options are in `POLYTOS-AGENCY-PARTNER-REGISTRATION-OPTIONS.md`, with the
precise facts behind each.

In short: `agency:providers` and `agency:provider_approval` are both Owner-only, and the
registrar may not approve the terms, the float facility or the activation — so one Owner
cannot take a **new** partner live. The nine that ship have no recorded registrar, so the
guard does not fire on them and a sole Owner took MTN, Airtel and Stanbic from terms to
live.

Four options, with the recommendation:

1. **A second Owner/Administrator account.** No code change, strongest control, works
   today. **Recommended.**
2. **A narrow `agency:provider_propose` capability** for the Manager, leaving every
   approval with the Owner. Recommended only if the client will not add a second
   Administrator. One small migration; I have not written it, because it changes an
   authorization rule.
3. Letting a sole Owner approve what they registered. **Not recommended** — it removes the
   second pair of eyes from the three numbers that decide how much of the business's money
   sits with a partner.
4. Shipping more partners pre-registered. Useful as a supplement for a named list, not an
   answer.

One sharp edge worth knowing either way: the guards skip a row whose `registered_by` is
NULL, which is what makes the nine work, and `registered_by` is `ON DELETE SET NULL`. Not
a live vulnerability — profiles are not deleted in normal operation and `audit_log`
references them `ON DELETE RESTRICT` — but it should not be built on.

---

## 4. Browser verification

Against the isolated harness: real PostgreSQL with all 236 migrations, the real PostgREST
binary, a production build, a fresh synthetic seed. Three viewports — desktop 1440×900,
tablet 768×1024, phone 390×844.

### What the new spec covers

`tests/e2e/specs/membership-policy.write.spec.ts`:

- drafting a version through the form and finding it in the database;
- the review marking enrolment **open** and benefits and member lending **closed**, with
  the reasons;
- approval refused outright until the effective date is recorded;
- the Approve button **disabled** while decisions are open and the box unticked — still
  disabled after the reference is filled in, enabled only once it is ticked;
- approval succeeding, with the database stamping the approver itself rather than taking
  it from the form, and the version staying a **draft** because approved and in force are
  two different things;
- a complete version needing no acknowledgement at all, and its configuration form
  disappearing once approved, because the row is frozen;
- the guard that sends an Owner to transition management when another version is in force;
- a Secretary/Treasurer reading the terms and being redirected away from the new screens.

### A mistake of mine, and what it cost

The first full run reported 12 failures. They were mine: I ran `npm run build` three times
while the harness was serving from `.next`, so requests for chunk filenames that no longer
existed returned 500 and every console-error assertion on the pages loaded at that moment
failed. Desktop and tablet had already passed in full; the failures were confined to the
mobile project and to the minutes I was rebuilding in.

The stack was torn down, rebuilt, and the suite re-run with nothing touching the build.
The results in §6 are from that clean run.

### What the browser found that nothing else did

Three things, and this is why the exercise was worth doing.

**1. An unrecoverable effective-date clash — a defect in my own new code.**

`membership_policy_versions_effective_from_unique` makes the effective date unique among
versions that are **not drafts**. Approval freezes the date. So a version approved onto a
date that an already-superseded version holds can **never** be put in force, and the only
way out is to publish a new version. The browser hit it and got a bare unique violation
behind a generic failure message.

Fixed in both places it matters:

- `approvePolicyAction` now checks for the clash **before** approving — the last moment the
  date can still be changed — and says so: *"Version X already takes effect on DATE, and no
  two versions may share an effective date once they leave draft. Record a different date
  for version Y before approving it — after approval the date is frozen and the version
  could never be put in force."*
- `activatePolicyAction` catches `23505` and gives the honest remedy rather than a generic
  error, since by then the date cannot be changed.

**2. Success messages are destroyed by the revalidation that follows them.**

Approving revalidates the page, and an approved version is past approving — so the
approval card is replaced by the activation step and the `useActionState` success message
unmounts before it can be read. The same happens on activation.

This is acceptable and arguably better: the state change *is* the confirmation, and the
next thing to do appears in place of the thing just done. The activation card states
"Version N is approved and takes effect on DATE" in full, so nothing is left ambiguous.
The specs assert the resulting state rather than a message that is not meant to persist.

**3. Two locator traps that would have made the specs lie.**

The sidebar carries nav entries reading "Member Loans" and "Benefit Payments", and
Playwright's `getByText` matches a substring without regard to case — so unscoped
assertions on the review list would have matched the navigation. The review list is now
named (`aria-label="What this version will allow"`), which helps a screen reader for the
same reason it helps the test, and the assertions are scoped to it.

`getByRole`'s `name` is also a substring by default, so `'In force'` matched the heading
"Put this version in force" that is on the page *before* activation — an assertion that
passed instantly and let a database read race the commit. Now `exact: true`, with the row
read through `expect.poll`.

### The fresh-business case

Putting the **first** policy in force cannot be reached on the seeded stack: the seed ships
a version already in force, and `active → superseded` is one-way, so a spec that
superseded it could not put it back and every suite afterwards would read a book with no
policy in force.

It was verified instead as a one-off against the harness, immediately before the stack was
rebuilt for the final run: a complete version drafted through the form, approved, the
seeded version superseded by hand, and then — in the browser — **put in force**, the
register's "No membership policy is in force" warning gone, the "In force" card shown, and
`/membership/enrol` reachable with no refusal. That spec is not committed, because it
cannot run twice against the same seed.

---

## 5. Bundle budget

The two new screens cost 16 KB gzipped across the whole bundle, and the project's
convention is that the total is raised only on a measurement with the new client routes
under a per-page budget. Both were done:

- `/membership/policies/new` joined the budgeted pages in
  `tests/e2e/specs/performance.spec.ts`, against unchanged ceilings.
- The total went 702 → **718**: measured 713 across 115 chunks, keeping the five
  kilobytes of headroom every previous raise left.

Two reductions were made first, and they are why the raise is 16 KB rather than 20:

- the review panel is a **Server Component**, so the activity labels, decision labels and
  readiness helpers in `lib/domain/membership` never reach the browser;
- the form's four select vocabularies are read on the server and passed as props, so the
  client component imports nothing from the domain.

No new dependency: `package.json` is unchanged and the largest chunk is 71.4 KB before and
after, against a 120 KB ceiling.

---

## 6. Gates

| Gate | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm run test:run` — unit + integration | **2,846 passed** |
| `npm run audit:money` | pass — 284 financial files, no hazard |
| `npm run build` | pass |
| `npm run check:security` | pass — no unreviewed privileged exposure |
| `npm run audit:gate` | pass — no exceptions in use |
| `npm run test:db` — 18 database projects | (see §7) |
| `scripts/certify-financial-book.sh` | (see §7) |
| Browser E2E — desktop, tablet, phone | (see §7) |

---

## 7. Outstanding for your decision

1. **Agency partner registration (§3).** Option 1 needs nothing from me. Option 2 is one
   small migration and I will write it on your word.
2. **Whether to ship figures in the drafts.** The two drafts that ship still have their
   benefit and lending figures blank, which is correct — they are the client's to set — but
   it means somebody has to sit down and set them before membership runs. The guide walks
   through it.

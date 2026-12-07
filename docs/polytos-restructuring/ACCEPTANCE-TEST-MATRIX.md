# POLYTOS — Acceptance Test Matrix

Every business workflow that must pass before the system is accepted.

**Last updated** 7 December 2026 · **Branch** `polytos-integration`, which now carries
Track A `23e084d` and Track B `e12e811`, plus the Phase 10 suite at `55561a5`. Track A's sections were recorded on
`polytos-customer-lending` and Track B's on `polytos-finance-agency`; branch transitions are
recorded in `SESSION-HANDOVER.md`.

**Every section of this matrix was verified on one track's branch, not on the combined
build.** That remains true after preliminary integration: a scenario proven on Track A was
proven against Track A's schema, navigation and capability set, and the combination is a
state neither track ever built. The plan for the **integrated** application is
`FINAL-OPERATIONAL-TEST-PLAN.md`, where every integrated scenario is marked `NOT VERIFIED`,
and its **§9** now says how to run each one. Nothing here may be read across to the integrated
build.

**§5 is now a real section.** The client supplied the A–G definitions in the accelerated
acceptance order of 7 December 2026, and 68 of the 69 scenarios implemented from them have
been executed against an empty, freshly migrated installation on `55561a5`. That run is
**preliminary**: §2 of the order requires every one of them to be rerun against the final
integrated release, and the 25 Phase 7-dependent scenarios of **§7** have not been executed
at all. Phase 10 is not certified.

**The preliminary integration's acceptance does not change that.** CI run 47677944259 on
`4bc1570` passed all four gates and the client verified it independently, and three isolated
browser projects have since been run on that head — `document-storage` 22 passed,
`opening-business` 19 passed, `fresh-install` 11 passed. That is a great deal of evidence that
the combined build works. It is **not** operational acceptance, because none of it runs the
business's life as a sequence, and because §8 of the acceptance order requires every final
acceptance scenario to be re-verified against the final integrated release.

## Columns

| Column | Meaning |
| --- | --- |
| **Role** | The account the workflow is performed as. |
| **Workflow** | The business operation, as a person would describe it. |
| **Expected outcome** | What must happen. |
| **Actual outcome** | What did happen, on the last run. `—` means not yet exercised. |
| **Test reference** | The spec file and test name, or the evidence file. |
| **Status** | Not started · In progress · Blocked · Implemented, not verified · Verified · Approved |

## Rules this matrix enforces

1. **A workflow is only Verified by a real browser submission** against the production
   Next.js build, real authentication and the real database authorization layer. A passing
   unit or database test is never sufficient — that is the lesson of Phase 1.
2. **Negative workflows count.** A control that cannot be proven to refuse is not a control.
3. **No fixture shortcuts.** The database is seeded from migrations, not from a fixture that
   pre-approves the policy or pre-activates a provider.
4. **No service-role credentials.** Staff authorization is exercised as staff.

---

## The test environment

| Component | What is used |
| --- | --- |
| Database | PostgreSQL 16, created empty, all migrations applied from zero |
| API | PostgREST 12.2.3 — the same server Supabase runs |
| Auth | The repository's own GoTrue-compatible shim (the only substitution) |
| Application | The production Next.js build, **not** the dev server |
| Browser | Chromium via Playwright, signed in as real Owner, Manager and Secretary accounts |
| Object storage | The real `supabase/storage-api:v1.28.3` under Docker, `STORAGE_BACKEND=file` — the same server Supabase runs, with a local disk behind it instead of S3. Brought up only for the `document-storage` project, by `tests/e2e/harness/storage.sh`. No paid service |
| Harness | `tests/e2e/harness/stack.sh up` |

Production (`lbmgfummtfqivjrjdcbx`) is never contacted. The old testing database is never
accessed. Every document uploaded in a test is synthetic.

**Three projects need a stack of their own**, because each spends something that cannot be
spent twice — the object store, an untouched installation, or the write-once monthly
convention:

```bash
E2E_STORAGE=1          E2E_PG_DB=lending_storage_e2e  bash tests/e2e/harness/stack.sh up
E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_opening_e2e  bash tests/e2e/harness/stack.sh up
                       E2E_PG_DB=lending_fresh_e2e    bash tests/e2e/harness/stack.sh up
```

Each skips itself and names its remedy when its stack is absent, so the ordinary CI run is
unaffected.

---

## 1. Phase 2 — mandatory acceptance scenarios

The fifteen scenarios the client requires for Phase 2, verbatim from the authorization of
3 December 2026. Every one was exercised in a browser against the production Next.js build,
the real PostgREST and the real database authorization layer, signed in as a real
Owner/Administrator, Manager and Secretary/Treasurer account. **No scenario was asserted by
SQL or RPC in place of the form.**

Run of 3 December 2026 — `1,180 passed · 53 skipped · 0 failed (20.0m) — 55 of them Phase 2's own, across three viewports`. Full log:
`evidence/phase-2/browser-suite.log`.

| # | Role | Workflow | Expected outcome | Actual outcome | Test reference | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P2-01 | Secretary | Registers a client | Client created, client number minted, visible in the register | Client created through the form; client number minted and the register links to the right record | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *registers a client, finds them, edits them, and the change sticks* | **Verified** |
| P2-02 | Secretary | Edits permitted customer information | Change persists; forbidden fields unavailable | Occupation and address corrections reached the database; the National Identification Number and document sections are absent from the form for this role | same test, plus *marks the field and keeps every answer when the form is refused* | **Verified** |
| P2-03 | Secretary | Registers a guarantor | Guarantor created with consent and identity verification intact | Guarantor registered from the directory, found by search, corrected, and attached to the borrower. Consent and identity requirements unchanged | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *registers a guarantor…* and *attaches a guarantor to the borrower they came in with* | **Verified** |
| P2-04 | Secretary | Enrols an eligible member | Membership number and savings account created correctly | Membership number issued, savings account opened, witness named, consent captured — after `20261203000200`, `20261203000400` and `20261203000500` | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *enrols an eligible client, takes the fee, and opens the savings account* | **Verified** |
| P2-05 | Secretary | Records applicable membership fees | Fee recorded and posted correctly | Registration fee posted as part of the same enrolment; the figure is the one the policy in force states | same test | **Verified** |
| P2-06 | Secretary | Records an authorized savings deposit | Deposit recorded; balance moves | Deposit recorded and the balance moved by the amount deposited | same test | **Verified** |
| P2-07 | Secretary | Accesses permitted loan preparation workflows | Draft created, edited, resumed, submitted | Application started from the form, resumed on the edit screen, and abandoned — recorded as `cancelled`/`withdrawn`, not as a credit rejection (decision D1) | `tests/e2e/specs/phase2-secretary-registration.write.spec.ts` › *starts a draft from the form, resumes it, and abandons it* | **Verified** |
| P2-08 | Secretary | **Cannot** approve restricted financial transactions | Refused at the data layer, with an explanation | On a genuinely pending application: no approve, reject, disburse or return-for-correction control, and no approval section at all — while the page itself renders | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-08* | **Verified** |
| P2-09 | Secretary | **Cannot** grant themselves additional permissions | Refused; no privilege escalation path | `/users`, `/users/new` and the role-assignment screens all refuse with an explanation. No interface reachable by this role writes `user_roles` or `role_permissions` | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-09* | **Verified** |
| P2-10 | Secretary | **Cannot** access restricted administration screens | Refused with an explanation, not a silent redirect | Each restricted screen lands on `/no-access`, naming the capability and the roles that hold it. No silent return to the dashboard anywhere | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-10* | **Verified** |
| P2-11 | Ordinary client | **Cannot** access staff registration screens | Refused | Every staff registration screen sends the borrower to `/portal` — deliberately not to `/no-access`, which would disclose the authorization model. The portal itself works | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-11*, *P2-11b* | **Verified** |
| P2-12 | Customer | **Cannot** access another customer's information | RLS identity clause returns exactly one row | A borrower reading another borrower's record gets their own portal; the identity clause returns exactly one row | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-12* | **Verified** |
| P2-13 | Manager, Owner | Existing functionality remains intact | No regression in staff management, capital, loans, customers, oversight, maker-checker | Eleven Manager screens open; the Manager is still offered the loan decision; still may **not** withdraw a submitted application (`loans:cancel` did not move); may abandon a draft (`loans:cancel_draft` did arrive); Owner administration and the audit trail open | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-13a*–*P2-13e* | **Verified** |
| P2-14 | Manager, Owner | Capital registration hotfix remains functional | Equity and borrowed capital still record and verify | The capital screens remain the Owner's; registration still opens, still marks its fields and still keeps the figures entered | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-14a*, *P2-14b*, and `tests/e2e/specs/capital.write.spec.ts` unchanged and passing | **Verified** |
| P2-15 | All staff roles | Navigation accurately reflects actual capabilities | No link leads to a refusal; no capability is unreachable | All 120 destinations the rail offers a Secretary/Treasurer were opened in turn. **None** refused. Before Phase 2 that list included `/clients/new`, `/guarantors/new` and `/membership/enrol` | `tests/e2e/specs/phase2-authorization.spec.ts` › *P2-15* | **Verified** |

### Viewport coverage

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | every scenario, including the write flows | **Verified** |
| Tablet 768×1024 | `phase2-authorization.spec.ts` in full — P2-08 to P2-15 | **Verified** |
| Mobile 390×844 | `phase2-authorization.spec.ts` in full, with the navigation drawer rather than the rail | **Verified** |

The write flows are asserted once, on desktop. Running them three times would register
the same person three times and post the same fee three times; the money is shared state.
What the three viewports do carry is every refusal, every navigation assertion and every
reachability walk — which is where a layout decision can hide a control.

### Defect-reproduction requirement

| Finding | Reproduction against the defect | Status |
| --- | --- | --- |
| F6 — Secretary bounced from `/clients/new`, `/guarantors/new`, `/membership/enrol` | `P2-F6` opens all three as that role. Against the pre-Phase-2 grants each redirected to the dashboard, so the test fails on the original implementation and passes on the corrected one | **Verified** |
| F6's failure mode — the silent redirect | `tests/integration/refusal-destination.test.ts` asserts the destination of a refusal for staff and for a customer separately. Against the original `guardPage` both returned a landing path, so the staff assertion fails | **Verified** |
| The forms discarding entered answers | *marks the field and keeps every answer when the form is refused* submits an invalid registration and reads the other ten answers back off the form. Against `defaultValue` they are empty | **Verified** |
| The enrolment screen with no witness to offer | The enrolment test names a witness. Against the `profiles` table read as a Secretary the list is empty and the screen says there is nobody | **Verified** |
| The membership record crashing for the counter | The enrolment test ends on the member's record and asserts no error boundary. Against the pre-`20261203000500` `medical_benefit_consumed()` the page is the error boundary | **Verified** |

---

## 1A. Phase 3 — mandatory acceptance scenarios

The twenty-four scenarios the client requires for Phase 3, verbatim from the authorization
of 3 December 2026 (§13). **All twenty-four have now been exercised in a browser**, at the
viewports §4.3 names, against the production build, the real PostgREST and the real
database authorization layer. Two specs carry them:

- `tests/e2e/specs/phase3-portal.spec.ts` — the reads and the refusals, run at
  1440×900, 768×1024 and 390×844.
- `tests/e2e/specs/phase3-account-provisioning.write.spec.ts` — the writes, run once, on
  desktop, because each provisions a real account, enrols a real member or posts real
  money.

### Reconciling the count

The interim handover reported *"Nine scenarios not started. Eleven implemented but not
verified. Three verified through existing regression tests"* — which totals 23, and the
client asked for the missing one to be found. It was never missing from the table. The
prose summary was wrong twice:

| Status in the interim table | Rows actually carrying it | Interim prose said |
| --- | --- | --- |
| **Not started** | 8 — P3-05, 07, 08, 09, 10, 12, 13, 14 | 9 |
| **Implemented, not verified** | 11 — P3-01, 02, 03, 04, 06, 11, 17, 18, 19, 20, 21 | 11 |
| **Verified** | 3 — P3-22, 23, 24 | 3 |
| **Verified for Phase 2; not re-run** | 2 — P3-15, P3-16 | *omitted entirely* |
| | **24** | 23 |

So: *not started* was over-counted by one, and the fourth status — the two scenarios
Phase 2 had proven for a different account — was dropped from the summary altogether.
8 + 11 + 3 + 2 = 24. No scenario was ever absent, and none has been added.

### The twenty-four

Every row names the test that proves it and the viewports it ran at. `D` = desktop
1440×900, `T` = tablet 768×1024, `M` = mobile 390×844.

| # | Scenario (verbatim) | How it was proven in a browser | Viewports | Status |
| --- | --- | --- | --- | --- |
| P3-01 | Secretary registers a client without creating a login | *P3-01 — registers a customer without creating a login*: the box left alone, the customer registered, `clients.profile_id` null in the database, and the record says "has no online account" and offers to create one | D | **Verified** |
| P3-02 | Secretary registers a client and creates a login | *P3-02 — registers a customer and creates a login*: the box ticked, a temporary password typed; one profile, `status = active`, `must_change_password = true`, and the password rendered nowhere on the resulting screen | D | **Verified** |
| P3-03 | Secretary creates a login for an existing client | *P3-03 — creates a login for an existing customer*: the Online Account panel on the record of the customer P3-01 registered; polled to `logins = 1`, and the customer record untouched | D | **Verified** |
| P3-04 | Manager and Owner can perform authorized account provisioning | *P3-04 — a Manager registers a customer with an online account* (and the audit trail names the Manager) and *P3-04 — the Owner is offered the same controls* | D | **Verified** |
| P3-05 | Customer signs in successfully using the configured credentials | *P3-05 — the configured credentials work*: signed in on the account P3-02 provisioned, with the password the officer typed | D | **Verified** |
| P3-06 | Temporary-password change is enforced | *P3-06 — the temporary password must be changed before anything else*: `/portal`, `/portal/loans` and `/portal/profile` all land on `/account/password`; the change is made through the form and `must_change_password` goes false; the portal then opens | D | **Verified** |
| P3-07 | Customer accesses their own dashboard | *P3-07 — the customer reaches their own dashboard*: "What you owe", the next payment date, and the dashboard total compared shilling-for-shilling against `loan_delinquency` | D, T, M | **Verified** |
| P3-08 | Customer views an actual loan and repayment schedule | *P3-08 — the customer views a loan and its repayment schedule*: the nine figures §4.1 lists, outstanding principal and outstanding interest as separate values, the payment plan, the history, and the missed instalments | D, T, M | **Verified** |
| P3-09 | Staff records a repayment and the updated balance appears in the customer portal | *P3-09 — a repayment recorded at the counter appears in the portal*: two browsers. The Owner takes the smallest payment the form will accept; the customer's balance falls, their screen changes, the new receipt number is on their own list, and the figure on the dashboard is the figure in the record | D | **Verified** |
| P3-10 | Customer can access authorized receipts and statements | *P3-10 — the customer reaches their statements and receipts*: the receipt number read from `loan_payments` is on the screen, and the statement opens with a print control | D, T, M | **Verified** |
| P3-11 | Existing client becomes a member without receiving a duplicate account | *enrolment adds a membership and not a second login*: the customer provisioned in P3-02, who has already chosen their own password, enrolled through `/membership/enrol`. One membership, one savings account, one login, the **same** `profile_id`, `password_set_at` unchanged, and `must_change_password` still false | D | **Verified** |
| P3-12 | Member signs in using the existing credentials | *the password they chose still works, and membership has appeared* (the newly enrolled customer) and *the same identity before and after enrolment* (the seeded member, whose client row carries exactly one `profile_id`, and it is the number they were already using) | D (new member), D+T+M (seeded member) | **Verified** |
| P3-13 | Member accesses membership information and savings | *P3-13 — the member reaches membership information and savings*: the membership number from the register, the status in the business's own words, the registration fee, member lending, member loans; the savings balance compared against `savings_account_register`; the benefits page. No staff attribution anywhere on it | D, T, M | **Verified** |
| P3-14 | Customer without membership cannot access restricted membership information | *P3-14 — membership-only data is neither offered nor reachable*: as an ordinary borrower, the three membership entries are absent from the navigation at every viewport, and typing each address yields "You are not a member", "You do not have a savings account", "Benefits are for members" — with no other member's number, no registration fee and not one money figure on the savings page | D, T, M | **Verified** |
| P3-15 | Customer A cannot access Customer B's records | *P3-15 — one customer cannot reach another customer's records*: the second borrower opens their own loan (200) and the other customer's (404, with the loan number absent from the document), and the staff loan register refuses them. Re-run for an account **this** phase provisioned, which is what the Phase 2 row did not cover | D, T, M | **Verified** |
| P3-16 | Customer cannot access administrative routes or APIs | *P3-16 — the customer cannot reach administrative routes*: thirteen staff paths, each landing on `/no-access`, the portal or sign-in — never on itself | D, T, M | **Verified** |
| P3-17 | Secretary cannot create an administrative account through customer provisioning | *P3-17 — customer provisioning cannot create a staff account*: the form offers no role, capability or staff field at all; `/users` refuses the counter with an explanation; and the account P3-02 produced holds `['client']` and nothing else, read from `user_roles` | D | **Verified** |
| P3-18 | Duplicate account creation is prevented | *P3-18 — duplicate account creation is prevented*: a customer who has an account is offered no second creation form, and registering somebody else onto the same sign-in number leaves that number with exactly one account. The officer is told so on the record — see the defect below | D | **Verified** |
| P3-19 | Failed provisioning is recoverable without duplicating customer records | *P3-19 — failed provisioning is recoverable without duplication*: the refused attempt registers the customer once and no account; the officer then finishes it from the customer's own page, on a free number, without touching the registration form again. One client row throughout | D | **Verified** |
| P3-20 | Authorized password recovery works | *P3-20 — authorized password recovery issues a temporary password*: issued through the Forgotten-password form; `must_change_password` back to true, and the credential rendered nowhere | D | **Verified** |
| P3-21 | Deactivated customers cannot access restricted portal functionality | Two scenarios, because there are two cases. *P3-21 — turning access off ends a session already open*: the customer is signed in, the Owner turns access off in another browser, and the open session no longer reaches the portal. *cannot sign in, and is told why*: the customer deactivated before the suite ran is refused at the form and told the reason | D (open session), D+T+M (fresh sign-in) | **Verified** |
| P3-22 | Existing staff authentication and authorization remain functional | The whole Phase 2 browser suite, re-run on this branch against this code — `phase2-authorization.spec.ts` at three viewports and `phase2-secretary-registration.write.spec.ts` on desktop — plus `auth.spec.ts`, `security.spec.ts` and `navigation.spec.ts` | D, T, M | **Verified** |
| P3-23 | Phase 2 registration workflows remain functional | Same run: `P2-01` to `P2-07` against the amended registration and enrolment forms, which now also carry the online-account block | D | **Verified** |
| P3-24 | The capital hotfix remains functional | Same run: `P2-14a`, `P2-14b` and `capital.write.spec.ts` | D, T, M | **Verified** |

### What the browser found that nothing else had

Four defects, all of them invisible to 2,919 unit and integration tests, and each corrected
in the same commit as the scenario that found it. Two more came out of the full regression
suite afterwards, and are tabulated below this one:

| Found by | Defect | Correction |
| --- | --- | --- |
| P3-18 | A registration whose online account was refused reported **success** and redirected to the customer's record, so the warning went back to a form nobody was looking at. The officer, having just typed a temporary password, read "this customer has no online account" with nothing to say the request had been refused | `createClientAndRedirect` carries a fixed token in the address; the client page renders a sentence of its own. Nothing from the URL is displayed |
| P3-21 | A customer deactivated while holding a valid token went round an **infinite redirect** — guard to sign-in, proxy to dashboard, guard to sign-in — and `ERR_TOO_MANY_REDIRECTS` was all they ever saw. Any deactivated account, staff included, was affected | The proxy no longer bounces a request the guard itself sent, identified by `isGuardRefusalReason` |
| P3-06 | The staff shell's header offered a search of the borrower register and the arrears list **unconditionally** — and a customer forced onto the password screen lives in that shell, so they were offered two destinations their own route guard refuses | Both gated on the capability the destination's guard reads |
| P3-06 | The password screen's back link was decided by `portal:view`, which `resolveAuthContext` suppresses while a temporary password is in force — so a customer was offered the staff account page they cannot open | It reads the role, which the temporary password does not suppress |

### What the full regression suite then found

The 24 scenarios test what Phase 3 built. The 1,281-test regression suite tests everything
the repository already guaranteed, and running it against the rebuilt portal found two more
defects — both in the new dashboard, both at desktop and phone, neither reachable by a
scenario that only asks whether the right information is on the page.

| Found by | Defect | Correction |
| --- | --- | --- |
| `accessibility.spec.ts` — *the borrower portal meets WCAG AA → /portal* | Two WCAG failures on the new dashboard. The figure grids were marked up as `<dl>` **description lists** whose children are paragraphs, because `MoneyStat` renders a label and an amount as `<p>` elements — axe's `definition-list` rule. And two links inside running sentences were distinguished from the text around them **by colour alone**, underlined only on hover — axe's `link-in-text-block` rule, a WCAG 1.4.1 failure for anyone who cannot see the hue | The two figure grids become `<div>` grids; the markup that does carry real `<dt>`/`<dd>` pairs keeps its `<dl>`. The two in-sentence links are underlined always, not on hover |
| `portal.spec.ts` — *the portal carries the lender's identity, not a generic shell* | **The lender's name vanished from the portal header at every width from 768px up.** Nine navigation entries sharing the brand's flex row consumed the whole 64rem column; the company name is the flexible cell in that row, and a flexible cell with nothing left to give is laid out at zero width. The borrower saw a logo, a sign-out button and no indication of whose system they were in | The navigation takes a full-width row of its own beneath the brand. Nothing competes with the company name for space, and nine entries have the column to themselves |

Two tests in that suite were **updated rather than fixed**, because what they assert moved
rather than broke. `benefits.spec.ts` and `savings.spec.ts` each opened `/portal` and read
a panel that §4.3 has since given a section of its own; both now open `/portal/benefits`
and `/portal/savings`. Every assertion in them is unchanged — the panels themselves were
reused without modification — and the dashboard still carries the savings summary that
links to the section.

### Viewport coverage — Phase 3

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | both Phase 3 specs — all 24 scenarios | **Verified** |
| Tablet 768×1024 | `phase3-portal.spec.ts` — the reads, the refusals and the navigation | **Verified** |
| Mobile 390×844 | `phase3-portal.spec.ts` — same, with the bottom bar and its **More** sheet | **Verified** |

The write scenarios are asserted once, on desktop, by the same rule Phase 2 used: running
them three times would provision the same customer three times. What a viewport can change
— what the navigation offers, whether a refusal holds, whether the page scrolls sideways —
is covered at all three.

One finding from the mobile run is worth recording because it nearly became a false
failure. Below `md` the portal bar holds four cells and a **More** button, and the other
five sections are in the sheet it opens. A walk that read the bar alone would report that a
customer on a phone is offered four destinations; the helper opens the sheet, and what is
inside it counts as offered.

### Credential handling in this suite

The authorization forbids exposing passwords, tokens or confidential information in logs,
workflows, screenshots or evidence. Every temporary password in the Phase 3 suite is
composed in the test process from that run's timestamp, typed into a `type="password"`
field — so the characters are never rendered — and never printed, never written to the
fixture manifest and never asserted on. Two scenarios assert the opposite direction
explicitly: that the screen which has just accepted a password does not contain it.

The 58 screenshots are at `docs/polytos-restructuring/evidence/phase-3/`, named
`<scenario>--<viewport>.png`, which is Phase 2's convention unchanged. Every name, phone
number and figure in them is invented; there is no customer in any of them.

---

## 1B. Phase 4 — mandatory acceptance scenarios

The twenty-eight scenarios the client requires for Phase 4, verbatim from the authorization
of 5 December 2026 (§11). **All twenty-eight have been exercised in a browser**, against the
production build, the real PostgREST and the real database authorization layer. The client's
own constraint on how they are proven is quoted here because it shaped every row: *"Use SQL
or RPC calls only for fixture preparation and independent result verification, not as
substitutes for actual browser workflows."*

Three specs carry the twenty-five that are Phase 4's own:

- `tests/e2e/specs/phase4-lending.write.spec.ts` — the ordinary loan, end to end, and the
  books. Scenarios 1–20, 24, 25.
- `tests/e2e/specs/phase4-member-lending.write.spec.ts` — member lending. Scenarios 21–23,
  and the Phase 4 / Phase 8 boundary.
- `tests/e2e/specs/phase4-lending.spec.ts` — the application workbench at 1440×900,
  768×1024 and 390×844.

Scenarios 26, 27 and 28 are regressions of approved work and are proven by the specs that
approved it, re-run in full on this branch.

### The twenty-eight

| Role | Workflow | Expected outcome | Actual outcome | Test reference | Status |
| --- | --- | --- | --- | --- | --- |
| Secretary/Treasurer | 1. Create an ordinary draft loan | A draft is created and the Secretary lands on the screen where it is worked on | Created; lands on `/loans/{id}/application` | `phase4-lending.write` P4-01 | **Verified** |
| Secretary/Treasurer | 2. Resume the draft | The draft reopens with every answer as left | Reopens complete | `phase4-lending.write` P4-02 | **Verified** |
| Secretary/Treasurer | 3. Edit permitted draft details | Permitted fields change; the change is confirmed | "The draft has been updated." | `phase4-lending.write` P4-03 | **Verified** |
| Secretary/Treasurer | 4. Add the required guarantors | A guarantor is captured and the requirement clears | Captured; requirement cleared | `phase4-lending.write` P4-04 | **Verified** |
| Secretary/Treasurer | 5. Attach supporting documents | The attachment panel is present, reachable from the requirement, and states what is needed | Panel, requirement and remedy all verified. **The upload itself is not exercised: this harness has no object store** — `PHASE-4-HANDOVER.md` §12 L-1 | `phase4-lending.write` P4-05 | **Verified, with the limitation stated** |
| Secretary/Treasurer | 6. An incomplete application provides actionable blockers | Every outstanding requirement explains itself and offers an action or a link | Each blocker carries explanation, remedy and route; the list is partitioned into what the counter can clear and what waits on an Owner | `phase4-lending.write` P4-06; `phase4-lending.spec` at three viewports | **Verified** |
| Secretary/Treasurer | 7. An invalid submission preserves what was entered | Every other answer survives the refusal | Survives; the field error is shown against its field | `phase4-lending.write` P4-07 | **Verified** |
| Secretary/Treasurer | 8. Submit a completed application | The application is submitted for approval | Submitted; the readiness statement and the submission sit together | `phase4-lending.write` P4-08 | **Verified** |
| Secretary/Treasurer | 9. Cancel an unapproved draft | The draft is cancelled, under `loans:cancel_draft`, with an audit record | Cancelled; the `loan.cancelled` audit row read back | `phase4-lending.write` P4-09 | **Verified** |
| Secretary/Treasurer | 10. Cannot cancel an approved or disbursed loan | Refused | Refused; no control offered | `phase4-lending.write` P4-10 | **Verified** |
| Secretary/Treasurer | 11. Cannot approve or disburse loans | Refused in the interface **and** at the RPC | Nothing rendered; the RPCs refuse the same session | `phase4-lending.write` P4-11 | **Verified** |
| Owner / Manager | 12. Approve an eligible loan | Approved, with the terms frozen | Approved | `phase4-lending.write` P4-12 | **Verified** |
| Owner / Manager | 13. Reject an application appropriately | Rejected through the existing workflow, with a reason, not deleted | `status = 'cancelled'`, `closure_kind = 'rejected'`, reason stored | `phase4-lending.write` P4-13 | **Verified** |
| Owner / Manager | 14. Approved loan terms cannot be improperly edited | Refused | Refused | `phase4-lending.write` P4-14 | **Verified** |
| Owner / Manager | 15. Disburse a loan successfully | Cash leaves once; the receivable is raised | Disbursed | `phase4-lending.write` P4-15 | **Verified** |
| Owner / Manager | 16. Insufficient funds prevent disbursement | Refused, with the shortfall explained | Refused by `assert_cash_funds_available` (P0001); the message is the database's, verbatim. The pre-condition is asserted in SQL first so the test cannot pass vacuously | `phase4-lending.write` P4-16 | **Verified** |
| Owner / Manager | 17. Duplicate disbursement is prevented | The second attempt posts nothing | Refused, from a second tab held open on the approved loan | `phase4-lending.write` P4-17 | **Verified** |
| Secretary/Treasurer | 18. Record an authorized repayment | The payment posts and is receipted | Posted and receipted | `phase4-lending.write` P4-18 | **Verified** |
| Secretary/Treasurer | 19. Schedules and outstanding balances update correctly | Both move by the payment, and agree with the book | Agree | `phase4-lending.write` P4-19 | **Verified** |
| Customer | 20. The portal reflects the correct loan and repayment information | Every figure agrees with the authoritative records; another customer's loan is refused | Agrees across loans, detail, repayments and statements; the other customer's loan refused | `phase4-lending.write` P4-20 | **Verified** |
| Secretary/Treasurer | 21. Prepare a member loan under valid membership settings | Prepared, within the eligibility ceiling the RPC computes | Prepared; the on-screen ceiling equals `max_eligible_loan` | `phase4-member-lending.write` P4-21 | **Verified** |
| Secretary/Treasurer | 22. Ineligible members are refused with clear explanations | Refused, and told why | Three ineligible members and a non-member; each member's own `blocking_reasons` read from the database and asserted present on screen | `phase4-member-lending.write` P4-22 | **Verified** |
| Secretary → Owner → Secretary | 23. An eligible member loan proceeds through its complete lifecycle | Prepared, submitted, approved with the savings pledged, disbursed, collected, closed, pledge released | All seven steps | `phase4-member-lending.write` P4-23a–d | **Verified** |
| — | 24. A fully repaid loan closes correctly | Closed, nothing outstanding | Closed; balance UGX 0 | `phase4-lending.write` P4-24 | **Verified** |
| Owner | 25. General Ledger, Trial Balance and cash balances reconcile | They foot, and agree with each other | Trial balance **Balanced**; 0 unbalanced journal entries; the ledger's cash agrees with `branch_cash_position.cash_at_hand`; no account reports more available than booked | `phase4-lending.write` P4-25, P4-F | **Verified** |
| Secretary/Treasurer | 26. Phase 2 registration workflows remain functional | Unaffected | Pass, in the full regression run on this branch | `phase2-secretary-registration.write`, `phase2-authorization` | **Verified** |
| Secretary → Customer | 27. Phase 3 account provisioning and customer portals remain functional | Unaffected, and correct **after** staff-recorded money | Pass, in the full regression run; and P4-20 re-reads the portal after a staff-recorded disbursement and repayment | `phase3-account-provisioning.write`, `phase3-portal`, P4-20 | **Verified** |
| Manager / Owner | 28. The capital hotfix remains functional | Unaffected | Pass, in the full regression run | `capital.write` | **Verified** |

### Viewport coverage — Phase 4

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | all three Phase 4 specs — every one of the 28 scenarios | **Verified** |
| Tablet 768×1024 | `phase4-lending.spec.ts` — the workbench: its actions, its outstanding requirements, its review, and a decided application | **Verified** |
| Mobile 390×844 | `phase4-lending.spec.ts` — the same, plus no horizontal overflow and the touch-target height | **Verified** |

The write scenarios are asserted once, on desktop, by the rule Phase 2 and Phase 3 used and
the client accepted: running them three times would lend, disburse and collect the same money
three times. What a viewport can change — whether the action panel is reachable, whether a
requirement's link is a link, whether the page scrolls sideways — is covered at all three,
because the workbench is the screen this phase rebuilt.

### Two scenarios in one test, and why

P4-15 (disbursement succeeds) and P4-17 (a duplicate is prevented) share a test. A duplicate
disbursement can only be honestly attempted by holding a second tab open on the loan *while
it is still approved*, disbursing in the first, and then pressing the second one's button —
which is a single sequence, not two. Both assertions are made, and both are named in the
test's title.

### Defect-reproduction evidence

The client's §11 asks for it *where practical*. The phase's first act was to reproduce F8 in
a browser as the Secretary/Treasurer: of the seven actions §5 names, the draft application
screen offered two. `PHASE-4-HANDOVER.md` §2 records what was found, screen by screen, and §12
records six further defects the correction exposed.

### Credential handling in this suite

Phase 3's rule, unchanged. Every temporary and chosen password in the Phase 4 suite is
composed in the test process from that run's own stamp, typed into a `type="password"` field
so the characters are never rendered, and never printed, never written to the fixture
manifest and never asserted on. The 50 screenshots are at
`docs/polytos-restructuring/evidence/phase-4/`, named `<scenario>--<viewport>.png`. Every
name, phone number and figure in them is invented; the harness's reserved `+25677210xxxx`,
`+2567721 8xxxx` and `+2567721 9xxxx` blocks exist for exactly this. There is no customer in
any of them.

---

## 1C. Phase 8 — mandatory acceptance scenarios

The thirty scenarios the client requires for Phase 8, verbatim from the authorization of
5 December 2026 (§13). **All thirty have been exercised in a browser**, against the
production build, the real PostgREST and the real database authorization layer. The
client's constraint is quoted here because it shaped every row: *"Test all relevant
viewports using actual browser workflows and authorization layers. Do not substitute SQL or
RPC calls for browser acceptance testing."*

Three specs carry the scenarios that are Phase 8's own:

- `tests/e2e/specs/membership-settings.write.spec.ts` — the settings screen, its refusals,
  its effects and what a save opens. Scenarios 2–10, 21–23, 25.
- `tests/e2e/specs/membership-fresh-install.write.spec.ts` — the Owner's first sight of an
  unconfigured installation and the monthly collection question. Scenarios 1, 9, 16, 22.
  Runs on an installation of its own, because the convention can only be answered once.
- `tests/e2e/specs/policy-update.spec.ts` — the retired routes and who may change the terms.
  Scenario 24.

The rest are regressions of approved work, proven by the specs that approved it and re-run
in full on this branch: scenarios 11–20 and 26–30.

### The thirty

| Role | Workflow | Expected outcome | Actual outcome | Test reference | Status |
| --- | --- | --- | --- | --- | --- |
| Owner | 1. Open Membership Settings on a fresh installation | The screen opens and states what is still to be decided | Opens; the unanswered monthly question is named, with its consequence | `membership-fresh-install.write` 'is told the consequence of each answer before choosing one' | **Verified** |
| Owner | 2. Configure membership registration fees | The fee is saved and put in force without any approval step | Saved; the configuration history records the handover from the previous terms | `membership-settings.write` 'saving a section puts it in force, and the history records the handover' | **Verified** |
| Owner | 3. Configure savings requirements | The minimum, the qualifying months and the two savings decisions save | Saved; the readiness panel moves savings to available | `membership-settings.write` 'sets all five of the decisions the brief requires, from this one screen' | **Verified** |
| Owner | 4. Configure member lending rules | Rate, basis, method, term, multiplier and cadence save together | Saved; 650 bps and a four-month weekly cadence read back | `membership-settings.write` 'names the field a refusal is about, and keeps what was typed beside it' | **Verified** |
| Owner | 5. Configure supported benefits | The benefit figures save and the screen says what they open | Saved; 'Benefit payments — Available' | `membership-settings.write` 'saves the benefit settings, and says what they open' | **Verified** |
| Owner | 6. All five required decisions are configurable | Each of the five is answerable from this one screen, with no raw field name | All five set in one pass; the three enums read back as the business words they were chosen by | `membership-settings.write` 'sets all five of the decisions the brief requires, from this one screen' | **Verified** |
| Owner | 7. Invalid settings produce field-specific explanations | The refusal names the field it is about, in business words | `aria-invalid` on 'Weekly collection up to (months)' alone, described by a message about weekly collection | `membership-settings.write` 'a refusal arrives in the business’s own words, on the field it is about', 'names the field a refusal is about…' | **Verified** |
| Owner | 8. Valid information survives a failed submission | Everything else typed is still there | 6.5, 5 and 9 preserved beside the refused field; the valid fields carry no invalid marking | `membership-settings.write` 'names the field a refusal is about, and keeps what was typed beside it' | **Verified** |
| Owner | 9. Saving complete settings makes enrolment available | Enrolment and savings become available on that one act | Available, with no further step | `membership-settings.write` 'saves the benefit settings, and says what they open'; `membership-fresh-install.write` 'records the answer, and what it opens becomes available' | **Verified** |
| Owner | 10. No manual policy version approval is required | No draft, approval, publication or in-force control anywhere on the screen | None present; the words are absent from the page, not hidden on it | `membership-settings.write` 'offers no draft, no approval and no publishing anywhere on the screen' | **Verified** |
| Secretary/Treasurer | 11. Register an eligible member | The client is enrolled, with a witness and a savings account | Enrolled; fee taken; account opened | `phase2-secretary-registration.write` 'enrols an eligible client, takes the fee, and opens the savings account' | **Verified** |
| Secretary/Treasurer | 12. Record membership fees | The fee is recorded against the member and the books move | Recorded; the trial balance still balances | `phase2-secretary-registration.write`, `savings.write` | **Verified** |
| Secretary/Treasurer | 13. Record savings deposits | The deposit posts and the balance moves by exactly that amount | Posts; balance and statement agree | `savings.write` | **Verified** |
| Secretary/Treasurer | 14. An eligible member applies for a loan | The application is prepared and submitted for a decision | Prepared and submitted; the Secretary is offered no approval | `phase4-member-lending.write` P4-21 | **Verified** |
| Secretary/Treasurer | 15. An ineligible member is refused with a clear explanation | The refusal names the figures that refuse them | Refused, with the shortfall stated | `phase4-member-lending.write` P4-22 | **Verified** |
| Owner | 16. Monthly repayment schedules are calculated correctly | February, a leap year, a month-end date and a multi-month term all land on the right dates; a term the cadence cannot schedule is refused rather than priced | Every worked example on the screen matches the database's own arithmetic; the unschedulable term is refused | `membership-fresh-install.write` 'shows every worked example, and marks the column it chose'; `phase4-member-lending.write` P4-M | **Verified** |
| Manager / Owner | 17. Authorized officers approve and disburse | Approval and disbursement succeed for the officers who hold them, and for nobody else | Approved and disbursed; the Secretary is not offered either | `phase4-member-lending.write` P4-23b, P4-23c | **Verified** |
| Secretary/Treasurer | 18. Recording a repayment updates the authoritative balances | The loan balance, the schedule and the ledger all move together | All three move; the trial balance balances | `payment.write`; `phase4-member-lending.write` P4-23d | **Verified** |
| Member (customer login) | 19. The member portal reflects correct balances | Savings, loan and membership figures match the authoritative records | Match, including after a settings save | `phase3-portal` | **Verified** |
| Member (customer login) | 20. Benefits are accessible | The benefit sections open and a claim can be followed | Open; the portal's Benefits section is present | `benefits.write`, `benefits.spec`, `phase3-portal` | **Verified** |
| Owner | 21. Changing settings does not reprice an existing approved loan | The approved loan's rate, method, basis and term are exactly as approved | Unchanged after a rate change | `membership-settings.write` 'changing the rate does not reprice a loan already approved' | **Verified** |
| Owner | 22. Historical repayment schedules are unchanged | Every instalment of every existing loan is identical before and after | Identical, instalment by instalment | `membership-settings.write` 'changing the rate does not reprice a loan already approved'; `membership-fresh-install.write` 'no schedule that existed before the answer moved' | **Verified** |
| Owner | 23. Historical entitlements and transactions are intact | Recorded savings movements, counted qualifying months and decided claims are untouched | Untouched; the member keeps operating under the terms they are governed by | `membership-settings.write`; `tests/db/membership-settings.test.ts` 'a save reaches the members already enrolled' | **Verified** |
| Secretary/Treasurer | 24. Unauthorized users cannot modify membership settings | The settings screen is read-only and the configuration history is refused outright | No control offered; the history refuses with the capability named | `policy-update` 'gives a Secretary no way to change the membership terms', 'refuses the configuration history outright' | **Verified** |
| Owner, Secretary/Treasurer | 25. A disabled feature stays safely unavailable and explains itself | The activity is withheld with the Owner's own reason, and the counter cannot take it on | Withheld; reads as a decision, not a fault; re-opening clears it | `membership-settings.write` 'a withheld activity reads as a decision, not as a fault', 're-opening it clears the explanation and restores the counter' | **Verified** |
| Secretary/Treasurer | 26. Ordinary client registration and lending still work | Unaffected by anything Phase 8 changed | Unaffected | `clients.write`, `loan-application.write`, `loan-lifecycle.write` | **Verified** |
| all staff roles | 27. Phase 2 permissions are intact | Every Phase 2 authorization scenario still holds, at three viewports | Holds | `phase2-authorization.spec` (desktop, tablet, mobile) | **Verified** |
| Customer | 28. Phase 3 customer portals are intact | Nine sections, own data only | Intact — and one Phase 8 repair was needed to keep them so (§6.2 of the handover) | `phase3-portal`, `phase3-account-provisioning.write` | **Verified** |
| all | 29. Phase 4 lending workflows are intact | The ordinary loan and the member loan both still run end to end | Both run | `phase4-lending.spec` (2 viewports), `phase4-lending.write`, `phase4-member-lending.write` | **Verified** |
| Owner | 30. Financial statements and the Trial Balance reconcile | The books balance after everything this phase can change | Balance; the certification script agrees | `reports.spec`, `savings.write` 'the trial balance balances after every movement in this file', `scripts/certify-financial-book.sh` | **Verified** |

### Viewport coverage — Phase 8

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | every one of the thirty scenarios | **Verified** |
| Tablet 768×1024 | `certification-responsive.spec.ts` on `/membership/settings` — no horizontal overflow, no console error; `policy-update.spec.ts`; `phase2-authorization.spec.ts` | **Verified** |
| Mobile 390×844 | the same three | **Verified** |

The write scenarios are asserted once, on desktop, by the rule Phase 2, Phase 3 and Phase 4
used and the client accepted: a save that mints a set of terms is a real business act, and
running it three times would mint three. What a viewport can change — whether a section's
Save is reachable, whether a readiness explanation is legible, whether the page scrolls
sideways — is covered at all three, because the settings screen is what this phase built.

### The one scenario verified at the database layer as well as a browser

Scenario 1 asks for the Owner's first sight of Membership Settings **on a fresh
installation**. The harness seeds a working book before the application starts, so there is
no browser session against a database with no company in it. What the browser proves is the
Owner's first sight of an installation whose monthly collection question has never been
answered; what the database proves is the rest of the empty-installation path — two shipped
drafts, nine open decisions, nothing in force, and the first Save adopting the shipped terms
rather than minting a third draft. Both are reported, separately, in
`PHASE-8-HANDOVER.md` §7 and §16.4. This is a limitation of the harness, not a scenario
proven by SQL instead of a browser.

### Defect-reproduction evidence

Nine defects were found during the phase and corrected; `PHASE-8-HANDOVER.md` §15 lists them.
The ninth was found *by this matrix* — `phase3-portal.spec.ts` is the first scenario in the
regression that reads a member's own screen after an Owner has saved something, and it found
that a settings save had closed three sections of the customer's own portal. It is the clearest
case the programme has produced for the rule at the top of this document: 2,086 passing
database tests did not find it.

### Credential handling in this suite

Phase 3's rule, unchanged through Phase 4 and Phase 8. No password is printed, written to a
manifest or asserted on. The 16 screenshots are at
`docs/polytos-restructuring/evidence/phase-8/`, named `p8-<scenario>-<slug>.png` and
`p8-s1-membership-settings--<viewport>.png`. Every name, phone number and figure in them is
invented. There is no customer in any of them.

---

## 1B. Phase 6 — mandatory acceptance scenarios

The thirty-five Phase 6 scenarios, plus the nine write workflows behind decisions D4 and
C. The authorization asks for "all 35 Phase 6 browser acceptance scenarios specified in
the project roadmap and original authorization"; the roadmap states Phase 6 as
requirements (§6.1, §6.2, F4, F11, F12, F14, Decision C) rather than as a numbered list,
so each scenario below names the obligation it answers.

Every one is a browser workflow against the production Next.js build, the real PostgREST
and the real database authorization layer, signed in as the seeded Owner/Administrator,
Manager and Secretary/Treasurer accounts. **No scenario claims a pass from SQL or an
RPC**: SQL appears only to read back what a form did.

Read-only scenarios: `tests/e2e/specs/phase6-agency.spec.ts`, run at all three viewports.
Write scenarios: `tests/e2e/specs/phase6-agency.write.spec.ts`, desktop only — they
register providers and approve terms, which is state the readiness gate and the posting
engine read.

| # | Role | Workflow | Expected outcome | Actual outcome | §  | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P6-01 | Owner | Opens Agency in the rail | Two groups, Agent Banking and Mobile Money; no "Consolidated Agency Reports" | Two groups; the third group absent | §6.1 | **Verified** |
| P6-02 | Owner | Reads each group's entries | Exactly three: Record Transaction, Register, Reports | Exactly three in each, no buttons inside a group | §6.1 | **Verified** |
| P6-03 | Owner | Reaches the Mobile Money counter from the rail | The counter opens | Opens on `/agency/record?module=mobile_money` | F12 | **Verified** |
| P6-04 | Owner | Opens both counters | Each offers only its own module's providers | Each counter offers its own module and names none of the other's providers | §6.1 | **Verified** |
| P6-05 | Owner | Opens both Register screens | A form, not an empty screen | Registration form present and complete in both modules | F14 | **Verified** |
| P6-06 | Owner | Opens both Reports entries | Each headed with its module | Headed "Agent Banking" and "Mobile Money" respectively | §6.1 | **Verified** |
| P6-07 | Owner | Looks for every pre-Phase-6 destination | All preserved as sections, none deleted | All twenty-one offered inside a module | §6.1 | **Verified** |
| P6-08 | Owner | Follows every section the rail offers | Each opens; none refuses | Every section opened; no refusal, no error boundary | F11 | **Verified** |
| P6-09 | Owner | Clicks into a float screen | The section list survives the trip | `?module=` is carried, so the sections remain | §6.1 | **Verified** |
| P6-10 | Owner | Looks for the four protected groups | Float, commission, settlement, reconciliation offered in both modules | All four present in both | §6.1 | **Verified** |
| P6-11 | Owner | Reads a section | The list marks the screen being read | `aria-current="page"` on exactly one chip | §6.1 | **Verified** |
| P6-12 | Owner | Reads every module link | No link names a provider | No provider name in any href or label | §3 | **Verified** |
| P6-13 | Owner | Reads an Agent Banking report | Names no Mobile Money provider | None named | §9 | **Verified** |
| P6-14 | Owner | Reads a Mobile Money report | Names no Agent Banking provider | None named | §9 | **Verified** |
| P6-15 | Owner | Transaction report, both modules | Each excludes the other | Excluded in both directions, by a database predicate | §9 | **Verified** |
| P6-16 | Owner | Commission report, both modules | Each excludes the other | Excluded in both directions — this was unscoped at the baseline | §9 | **Verified** |
| P6-17 | Owner | Settlement report, both modules | Each excludes the other | Excluded in both directions — also unscoped at the baseline | §9 | **Verified** |
| P6-18 | Owner | Reads the cash and reconciliation sections | They say they are cross-module | The scope line says a cash count is a branch's and a till's, not a provider's | §9 | **Verified** |
| P6-19 | Owner | Compares the two modules against the registry | Every provider belongs to exactly one module | All seven categories partitioned; no provider in neither | §6.1 | **Verified** |
| P6-20 | Owner | Opens the pending queue and the history | Each is its module's | Scoped by `provider_category`, titled by module | §6.1 | **Verified** |
| P6-21 | Owner | Opens the account register in each module | Lines in one, banks in the other | Wording and rows follow the module | F14 | **Verified** |
| P6-22 | Manager | Opens the registration screen | Reaches it — the deadlock refused this | Opens, headed "Register Bank" | F4 / D4 | **Verified** |
| P6-23 | Manager | Reads the registration screen | Proposal controls offered; configuration controls not | Register and revise cards present; no money-model, facility, limit or activation card | D4 | **Verified** |
| P6-24 | Manager | Tries the screen that opens an agent account | Refused | Refused with an explanation | D4 | **Verified** |
| P6-25 | Manager | Follows every section offered them | None refuses | No refusal | F12 | **Verified** |
| P6-26 | Secretary | Reads the rail | Counter in both modules, registration in neither | Counter offered in both; no Register entry | §6.2 | **Verified** |
| P6-27 | Secretary | Follows every section offered them | None refuses | No refusal | F12 | **Verified** |
| P6-28 | Secretary | Looks for the reconciliation sections | Not offered at all | Absent — they need `agency:reconcile` | F12 | **Verified** |
| P6-29 | All | Reads the section list at this width | Fits the viewport, hit-testable | No sideways spill; every chip hit-testable at 1440, 768 and 390 | §6 | **Verified** |
| P6-30 | All | Uses the counter at this width | Usable | Usable at all three widths | §6 | **Verified** |
| P6-31 | All | Uses the registration screen at this width | Every field reachable | All fields and the submit button on screen at all three widths | §6 / F14 | **Verified** |
| P6-32 | All | Reads the module reports at this width | Fits the viewport | No sideways spill at any width | §6 | **Verified** |
| P6-33 | All | Goes from registration to the account register | Reachable | Reachable in both modules | F14 | **Verified** |
| P6-34 | All | Follows a section link | The module is still named | Module heading and sections preserved | §6.1 | **Verified** |
| P6-35 | All | Visits `/agency` with no module | Behaves as it did before Phase 6 | Unscoped visit still works; no module nav rendered | §6.1 | **Verified** |
| P6-W1 | Manager | Registers a provider through the form | Row created, provisional and inactive, registrant recorded | Created through the form; `is_provisional`, not `is_active`, registrant is the Manager | D4 | **Verified** |
| P6-W2 | Manager | Revises the terms they proposed | Rate and reference change, no developer involved | Rate 300 → 30 bps and the reference updated, read back from the register on screen | Decision C | **Verified** |
| P6-W3 | Owner | Approves what the Manager registered | Provider leaves provisional; approver ≠ registrant | Confirmed; `registered_by <> terms_approved_by`; approver is the Owner | D4 | **Verified** |
| P6-W4 | Manager | Looks for the approval control | Not offered; the row stays provisional | No approval or activation card; row untouched | D4 | **Verified** |
| P6-W5 | Owner | Tries to approve their own registration | Refused on screen, SD001 preserved | Refused with the separation-of-duties sentence; the row stays provisional | §4 / SD001 | **Verified** |
| P6-W6 | Manager | Tries to revise a confirmed provider's terms | Not offered | Confirmed providers absent from the revision picker | Decision C | **Verified** |
| P6-W7 | Manager | Revises only the rate | The commission model and source are unchanged | Both left as they were; "Leave as it is" is the first option on each | Decision C | **Verified** |
| P6-W8 | Manager | Submits a rate the database refuses | Refusal names the field; nothing is lost or changed | The typed value survives; the stored rate is unchanged | F15 | **Verified** |
| P6-W9 | Manager | Revises terms after transactions have posted | Commission already earned is untouched | Every posted transaction still carries the rate it posted at | §5 | **Verified** |

### Viewport coverage

| Viewport | What ran there | Status |
| --- | --- | --- |
| Desktop 1440×900 | P6-01 … P6-35 and P6-W1 … P6-W9 | **Verified** |
| Tablet 768×1024 | P6-01 … P6-35 | **Verified** |
| Mobile 390×844 | P6-01 … P6-35, with the navigation drawer rather than the rail | **Verified** |

### Defect-reproduction requirement

| Finding | Reproduction against the defect | Status |
| --- | --- | --- |
| F4 — the provider activation deadlock | P6-W1 → P6-W3 are the sequence that was impossible before `20261204140000`: a Manager proposes, the Owner approves, neither is the other. Against the pre-D4 grants P6-22 and P6-W1 fail at the screen | **Verified** |
| The six unscoped report views | P6-16 and P6-17 read a module's commission and settlement reports and require the other module absent. Against the pre-`20261204150000` views both fail | **Verified** |
| `categoriesForScope` leaving five categories in neither module | P6-19 compares both modules against the live registry; the unit partition test asserts disjoint and total | **Verified** |
| The terms revision form submitting nothing | P6-W2 reads the revised rate back off the register. Against the uncontrolled provider picker the form never submits, so it fails. `tests/integration/form-select-restore.test.ts` is the static sweep, checked to fail on the commit before the fix | **Verified** |
| F14 — "Register an agent account" with no form | P6-05 and P6-31 open both Register screens and require the fields and the submit button | **Verified** |
| F12 — Mobile Money unreachable | P6-03 reaches the Mobile Money counter from the rail itself, not by URL | **Verified** |
| A 30px filter chip on a phone | P6-29 measures every chip's rendered height at 390×844, 768×1024 and 1440×900 against the 44px touch floor and the 32px pointer floor. Against `text-xs`/`py-1.5` it fails at the phone width and passes at the other two, which is the defect exactly | **Verified** |
| The section list prefetching every section | `performance.spec.ts › /agency/reports` measures requests in the browser. §6.1 turned the chip row into the module's navigation, so a default `<Link>` had the browser fetch around twenty report payloads on arrival: 56 requests against a 55 budget, growing by one with every provider registered. `RowLink` is the fix; the budget is the reproduction, and it was not raised | **Verified** |

---

## 2. Role-permission acceptance

Which roles may perform which class of act. Proven positively for the holder and negatively
for the non-holder — both halves, because a matrix proved only positively is a matrix that
has not been tested at all.

| Act class | Owner/Admin | Manager | Secretary | Client | Member | How it was proven | Status |
| --- | :-: | :-: | :-: | :-: | :-: | --- | --- |
| View operational records | ✔ | ✔ | ✔ | own only | own only | P2-13a opens eleven Manager screens; P2-15 opens all 120 the counter is offered; P2-12 confirms a borrower reads only their own | **Verified** |
| Create customer records | ✔ | ✔ | ✔ *(Phase 2)* | ✘ | ✘ | P2-01 and P2-03 create both through the form as the counter; P2-11 refuses an ordinary client every registration screen | **Verified** |
| Edit permitted customer information | ✔ | ✔ | ✔ | own account | own account | P2-02 corrects a client and reads the change back out of the database; the restricted fields are absent from the form, not merely disabled | **Verified** |
| Submit for approval | ✔ | ✔ | ✔ | ✘ | ✘ | P2-07 prepares a draft; `aPendingApplication` submits one through the button | **Verified** |
| Approve | ✔ | ✔ *(loans)* | ✘ | ✘ | ✘ | P2-13b finds the decision on the screen for a Manager; P2-08 finds none of it for the counter, on an application that genuinely awaits one | **Verified** |
| Reject | ✔ | ✔ | ✘ | ✘ | ✘ | P2-13b asserts *reject* and *return for correction* are offered; P2-08 asserts neither is | **Verified** |
| Verify | ✔ | ✔ *(not capital)* | ✘ | ✘ | ✘ | P2-14a refuses the counter the capital screens; the role holds no capability matching `%verify%` | **Verified** |
| Reverse | ✔ | ✔ *(agency only)* | ✘ | ✘ | ✘ | the role holds no capability matching `%reverse%`; P2-13c proves `loans:cancel` did not move to the Manager either | **Verified** |
| Deactivate / change status | ✔ | ✔ *(clients)* | ✘ | ✘ | ✘ | the counter holds neither `clients:status` nor `clients:archive`; the membership spec proves it can neither suspend nor terminate a membership | **Verified** |
| Configure the business | ✔ | ✘ | ✘ | ✘ | ✘ | the counter holds `settings:view` and not `settings:update`; P2-10 refuses the screens that write | **Verified** |
| Administer users and roles | ✔ | ✘ | ✘ | ✘ | ✘ | P2-09 refuses `/users`, `/users/new` and the role screens. No interface this role can reach writes `user_roles` or `role_permissions` | **Verified** |

### Decision D1 — the one capability this phase created

| Act | Owner/Admin | Manager | Secretary | How it was proven | Status |
| --- | :-: | :-: | :-: | --- | --- |
| Abandon a **draft** application (`loans:cancel_draft`) | ✔ | ✔ | ✔ | P2-07 abandons one as the counter and reads back `cancelled`/`withdrawn`; P2-13e finds the control for a Manager | **Verified** |
| Withdraw a **submitted** application (`loans:cancel`) | ✔ | ✘ | ✘ | P2-13c finds no such control for a Manager on an application that really is pending. Had the migration widened the existing capability instead of declaring a new one, this fails | **Verified** |

The separation that matters is in `cancel_loan()` and in the loan transition guard, not in
the grant list: the function accepts `loans:cancel_draft` **only while the loan is a draft**
and requires `loans:cancel` beyond that, and `20261203000300` taught the guard the same
rule, because the guard re-checks independently and a function corrected alone yields a
capability that appears to work and then fails at the trigger.

### Decision D10 — the one capability Phase 4 created

| Act | Owner/Admin | Manager | Secretary | How it was proven | Status |
| --- | :-: | :-: | :-: | --- | --- |
| **Prepare** a member loan application (`member_loans:create`) | ✔ | ✔ | ✔ *(Phase 4)* | P4-21 prepares one at the counter under a valid configuration, within the ceiling `assess_member_loan_eligibility` computes; P4-22 refuses three ineligible members and a non-member, each with that member's own `blocking_reasons` | **Verified** |
| **Approve** a member loan (through `loans:approve` — there is no `member_loans:approve`) | ✔ | ✔ | ✘ | P4-23b approves as the Owner. `loans:approve` is absent from the counter's grants, and migration `20261204010000` re-asserts its absence in the same transaction that makes the grant above. Every eligibility rule is enforced inside `validate_loan_for_approval` whoever the approver is, so no separate member-loan approval capability exists to grant or withhold | **Verified** |

Preparing an application decides nothing and posts no journal entry. The eligibility rules
are unchanged: `assess_member_loan_eligibility()` and `approve_member_loan()` were not
touched by Phase 4.

Two rows of the main table above were re-proven in Phase 4 against the loan lifecycle rather
than against a pending application alone: **Approve** (P4-11 — the counter is offered no
decision and the RPC refuses its session; P4-12 — the Owner's decision posts) and **Reverse**
(P4-10 — an approved or disbursed loan cannot be cancelled at the counter).

The authoritative per-capability matrix is `ROLE-PERMISSION-MATRIX.md`. The sweep behind the
`✘` columns is in `PHASE-2-HANDOVER.md` §8.4: the Secretary/Treasurer holds 60 of 135
capabilities and none matching `%approve%`, `%verify%`, `%reverse%`, `%assign_role%`,
`users:%`, `audit:%`, `capital:%`, `%disburse%`, `%write_off%` or `%reschedul%`. The only
hit is `settings:view`, which is read-only.

---

## 3. Financial control acceptance

Controls that must hold in every phase. A regression here fails the programme regardless of
feature completeness.

| # | Control | Expected outcome | Status |
| --- | --- | --- | --- |
| FC-01 | Maker ≠ checker on capital | The recorder cannot verify their own contribution | **Verified** (hotfix run) |
| FC-02 | Maker ≠ checker on agency transactions | Enforced at the data layer, not by hiding a button | **Verified** (existing suite) |
| FC-03 | Maker ≠ checker on agency provider approval | The registrant cannot approve — SQLSTATE SD001 | **Verified** (existing suite) |
| FC-04 | Maker ≠ checker on float trades | Recording moves no money; posting needs a second holder | **Verified** (existing suite) |
| FC-05 | Double-entry integrity | The general ledger and trial balance move correctly on verification | **Verified** (hotfix evidence) |
| FC-06 | RLS is the real boundary | A direct API caller bypassing the application is still refused | **Verified** (existing suite) |
| FC-07 | No privilege escalation | No role can widen its own grants | **Verified** (Phase 2 — P2-09; and no interface the counter can reach writes `user_roles` or `role_permissions`. The staff-creation action still inserts the role **as the administrator**, so the escalation guard applies rather than being bypassed by the service key) |
| FC-08 | Forced password change gate | Blocks every route including the portal | **Verified** (existing suite) |
| FC-09 | Customer data isolation | Identity clause returns exactly one row | **Verified** (Phase 2 — P2-12, and P2-11 proves the refusal does not leak the authorization model to a customer) |
| FC-10 | Pending transactions do not affect balances | Unverified records move nothing | **Verified** (existing suite) |
| FC-11 | Cash must exist before it leaves | A disbursement larger than the till is refused, with the shortfall named | **Verified** (Phase 4 — P4-16; `assert_cash_funds_available`, P0001, the database's own message passed through verbatim. The pre-condition is asserted in SQL first, so the test cannot pass vacuously) |
| FC-12 | The same money cannot be released twice | A second disbursement posts nothing | **Verified** (Phase 4 — P4-17, attempted from a second tab held open on the approved loan) |
| FC-13 | An approved loan's terms are frozen | The terms cannot be edited after approval | **Verified** (Phase 4 — P4-14) |
| FC-14 | No income or cash movement is recognised twice | The receivable is raised once, the cash leaves once, the interest is recognised once | **Verified** (Phase 4 — P4-F, read out of the journals; and `npm run certify:financial`, 39 pass / 2 explained / 0 vacuous / 0 fail) |
| FC-15 | Maker ≠ checker on lending | The officer who prepares an application cannot decide it or disburse it | **Verified** (Phase 4 — P4-11 in the interface and at the RPC; the application screen deliberately carries none of the checker's acts) |

---

## 4. Business workflows — full programme

The workflows the business must be able to complete end to end before the system is
accepted. Phase-scoped, and mostly not yet exercised.

| # | Role | Workflow | Phase | Status |
| --- | --- | --- | --- | --- |
| W-01 | Owner | Open the books: record owner's equity capital | 5 | **Verified** (hotfix) |
| W-02 | Manager → Owner | Record borrowed capital with interest, and verify it | 5 | **Verified** (hotfix) |
| W-03 | Secretary | Record a cash capital contribution with an internal voucher | 5 | **Not started** — Decision A |
| W-04 | Secretary | Register a client, then find and edit them | 2 | **Verified** (Phase 2 — P2-01, P2-02) |
| W-05 | Secretary | Register a guarantor and attach them to a borrower | 2 | **Verified** (Phase 2 — P2-03) |
| W-06 | Secretary | Enrol a member, take the fee, open the savings account | 2 | **Verified** (Phase 2 — P2-04, P2-05, P2-06) |
| W-07 | Secretary | Prepare, resume, submit and cancel a loan application | 2, 4 | **Verified** (Phase 2 — P2-07; and Phase 4 — P4-01, P4-02, P4-03, P4-04, P4-06, P4-08, P4-09, on the screen the work is now done on) |
| W-08 | Manager | Approve a submitted loan | 4 | **Verified** (Phase 4 — P4-12; and P4-13 for the rejection) |
| W-09 | Owner | Disburse an approved loan | 4 | **Verified** (Phase 4 — P4-15; P4-16 and P4-17 for the two refusals that must hold) |
| W-10 | Secretary | Record a repayment and give the customer a receipt | 2, 4 | **Verified** (Phase 4 — P4-18 records and receipts it as the counter; P4-19 proves the schedule and the balance move with it) |
| W-11 | Staff | Create an online account for a customer at registration | 3 | **Verified** (Phase 3 — §1A; and Phase 4 — P4-01 registers a borrower with a login at the counter and P4-20 signs in as them) |
| W-12 | Staff | Create an online account later for a customer who declined | 3 | **Verified** (Phase 3 — §1A) |
| W-13 | Customer | Sign in and see loans, schedule, history, receipts, statements, notifications | 3 | **Verified** (Phase 3 — §1A; re-verified in Phase 4 after staff-recorded money — P4-20) |
| W-14 | Member | Sign in and see savings transactions, membership status, benefits, obligations | 3 | **Verified** (Phase 3 — §1A) |
| W-15 | Owner | Register a new, previously unknown banking provider *(Scenario E step 1)* | 6, 7 | **Blocked** — F4 / Q1 |
| W-16 | Manager → Owner | Propose provider terms and have them approved | 6 | **Blocked** — Q1 |
| W-17 | Owner | Revise a live provider's commission terms through the interface | 6, 7 | **Not started** — Decision C |
| W-18 | Secretary | Record an agent banking transaction | 6 | **Not started** |
| W-19 | Secretary | Record a Mobile Money transaction from the Mobile Money module | 6 | **Not started** — F12 |
| W-20 | Secretary | Take a utility or bill payment (Yaka, water, GOtv, DStv, school fees) | 7 | **Not started** — Decision D2 |
| W-21 | Owner | Open the membership programme from a single settings form | 8 | **Verified** (Phase 8; and again from nothing on 6 Dec 2026 — the opening-business suite answers all ten decisions and the write-once convention from the settings screen on an installation holding only the bootstrapped Owner, and membership becomes available in that act) |
| W-22 | Owner | Change a membership rule and be told what it means for existing members | 8 | **Verified** (Phase 8 — the effects panel sits on the settings screen above the Save). **One part is not delivered:** no screen records an individual member's acceptance of the changed terms. Reviewed, measured and put to the client as Q7 — `INTEGRATION-READINESS-REPORT.md` §4.4 |
| W-23 | Member | Take a member loan against savings | 4, 8 | **Verified as a workflow** (Phase 4 — P4-21, P4-23a–d, under a valid configuration in an isolated fixture). **Not yet available on a fresh installation**, which needs Phase 8 — the two readinesses are distinguished in `PHASE-4-HANDOVER.md` §6, as the client's §9 requires |
| W-24 | Secretary | Record a member savings deposit and a withdrawal request | 2, 4 | **Not started.** Savings deposits and withdrawals are **outside the client's Phase 4 work order**, whose §4–§12 are loan applications and member lending; the phase label here predates that order |
| W-25 | Manager | Approve and post a savings withdrawal | 4 | **Not started** — outside the client's Phase 4 work order, as W-24 |
| W-26 | Secretary → Manager → Owner | Open, assess and pay a benefit claim | 4 | **Not started** — outside the client's Phase 4 work order, as W-24 |
| W-27 | Secretary | Attach a supporting document to a loan application and retrieve it | 4 | **Verified** 6 Dec 2026 against real object storage — `tests/e2e/specs/document-storage.write.spec.ts`, 22 tests, `evidence/document-storage/`. Upload, storage, metadata, retrieval, validation, refusal of unauthorized access, cross-customer isolation, a private bucket, failure recovery, and refusal of replacement or deletion |
| W-28 | Owner → Secretary → member | Open a business from nothing: sign in, configure the company, create the staff, open membership, register and enrol the first member, and have that member reach their portal | 2, 3, 8 | **Verified** 6 Dec 2026 — `tests/e2e/specs/opening-business.write.spec.ts`, 19 tests, `evidence/opening-business/`. From a newly migrated installation holding only the bootstrapped Owner, with no seeded book |
| W-29 | Owner | Import an existing portfolio: clients, members, live loans, repayment history, outstanding balances, schedules, savings and opening balances | — | **Not possible today.** No import capability of any kind exists, and `disburse_loan(p_loan_id)` takes no date, so history cannot be posted as history. Assessed read-only; proposal and accounting risks in `EXISTING-PORTFOLIO-IMPORT-ASSESSMENT.md`. **Q9** |

---

## 5. Scenarios A–G — the preliminary Phase 10 run

> **The definitions are no longer missing.** The client supplied them in the accelerated
> acceptance order of 7 December 2026, §1. They are **not** the A–G the Phase 1 audit
> guessed at: that fragment ("Scenario E step 1: register a new, previously unknown banking
> provider") belongs to the Phase 7-dependent set, which is **§7** below. Open question
> **Q4** in `DECISION-LOG.md` is answered and should be closed.

Implemented as `tests/e2e/specs/phase10-lifecycle.write.spec.ts` — 69 browser tests in a
Playwright project of their own, `phase-10`.

**Why a project of its own, with no seeded fixtures.** Scenario G reconciles cash, capital,
receivables, savings, income and the trial balance against the authoritative records. On a
seeded stack none of those totals would mean anything, because the fixtures would have
written most of them. So the suite begins from an installation that holds nothing but the
bootstrapped Owner, and a guard in `beforeAll` refuses to run unless that is actually true —
it asserts exactly one non-client `user_roles` row and that the Owner still owes a password
change. The suite cannot quietly certify a database somebody else wrote.

### How it was run

```bash
bash tests/e2e/harness/stack.sh down
rm -f .e2e/state/phase10-*.json
E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh up
source <(E2E_OPENING_BUSINESS=1 E2E_PG_DB=lending_phase10_e2e bash tests/e2e/harness/stack.sh env)
E2E_PHASE_10=1 npx playwright test --project=phase-10
```

The teardown and the state removal are not optional. The guard is doing its job when a
re-run against the populated database refuses — that was observed, and it is the reason
the three lines above come before the fourth.

### Result of the last run

| | |
| --- | --- |
| **Passed** | 68 |
| **Skipped** | 1 — C-04, for the recorded reason below |
| **Failed** | 0 |
| **Duration** | about 3 minutes, one worker, serial |
| **Evidence** | 55 screenshots under `evidence/phase-10/scenario-a` … `scenario-g` |
| **Commit** | `55561a5` on `polytos-integration` |

**Phase 10 is NOT certified by this run, and must not be recorded as certified.** §2 of the
order requires every preliminary scenario to be rerun against the final integrated release,
and the Phase 7-dependent scenarios of §7 below have not been executed at all.

### Scenario A — Business setup
**Role** Owner · **16 passed**, 0 failed

An installation holding nothing but the bootstrapped Owner becomes a business that can trade: password changed, company named, staff created, lending and membership configured, accounts installed.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **A-01** | the installation holds the one bootstrapped Owner and no book | Passed. |
| **A-02** | the Owner signs in and is made to change the bootstrap password | Passed. |
| **A-03** | the dashboard of a business with no book says so in words | Passed. |
| **A-04** | the company details save, and the shell then carries the name | Passed. |
| **A-05** | the Owner creates the Manager | Passed. |
| **A-06** | the Owner creates the Secretary/Treasurer | Passed. |
| **A-07** | the Owner configures the ordinary lending requirements | Passed. First run was **correctly refused**: the ceiling was below a seeded product maximum. Test corrected, not the application. |
| **A-08** | the Owner configures the applicable financial accounts | Passed. |
| **A-09** | the chart of accounts is installed and every cash account is postable | Passed. |
| **A-10** | nothing is running yet, and the screen says which decisions are open | Passed. |
| **A-11** | the general section is saved, which is what opens enrolment | Passed. |
| **A-12** | the savings decisions are answered | Passed. |
| **A-13** | the member-lending decisions and the monthly convention are answered | Passed. |
| **A-14** | the benefit decisions are answered | Passed. |
| **A-15** | membership is now available, in the settings and in the database | Passed. |
| **A-16** | the Owner puts the member loan product on offer | Passed. Added after E-05 showed `ML` ships inactive by design — its price comes from the membership policy, so it cannot be offered until those decisions are made. |

### Scenario B — Capital
**Role** Manager, then Owner · **6 passed**, 0 failed

Cash capital is recorded by one officer and verified by another, the voucher is generated, and the ledger moves only on verification.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **B-01** | the Manager signs in and settles their own password | Passed. |
| **B-02** | the capital is recorded, and nothing has posted yet | Passed. |
| **B-03** | an internal capital voucher was generated for it | Passed. |
| **B-04** | verification posts the journal and moves cash and equity | Passed. |
| **B-05** | the available operating funds rose by the capital | Passed. |
| **B-06** | the General Ledger and the Trial Balance reconcile | Passed. |

### Scenario C — Customer management
**Role** Secretary / Treasurer, then the customer · **5 passed**, **1 skipped**, 0 failed

A client and a guarantor are registered, documents have a place to go, an online account is created, and the customer sees their own records and nothing else.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **C-01** | the Secretary signs in and settles their own password | Passed. |
| **C-02** | registers an ordinary client, with an online account | Passed. |
| **C-03** | registers a guarantor against that client | Passed. |
| **C-04** | the client record offers a place to file supporting documents | **Skipped, for a recorded reason.** The screen is asserted; the upload itself needs an object store this stack does not start, and is certified by `--project=document-storage` (22 passed) against the real `supabase/storage-api`. |
| **C-05** | the customer signs in to their own portal | Passed. |
| **C-06** | the customer reaches their own records and no staff route | Passed. |

### Scenario D — Ordinary lending
**Role** Secretary, then Owner · **11 passed**, 0 failed

A draft becomes an approved, disbursed, collected and finally cleared loan, with the customer portal agreeing at every step.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **D-01** | creates a draft loan application | Passed. |
| **D-02** | the draft can be left and resumed from the register | Passed. |
| **D-03** | the application is edited while it is still a draft | Passed. |
| **D-04** | a guarantor is attached and the undertaking taken | Passed. First run was **correctly refused** — the acceptance checkbox was not ticked, and a signature against terms nobody accepted is not evidence. |
| **D-05** | the outstanding requirements are shown, and then are none | Passed. |
| **D-06** | the application is submitted for approval | Passed. |
| **D-07** | the Owner approves it | Passed. First run was **correctly refused** — the guarantor had no identification number. |
| **D-08** | the Owner disburses it, and the money leaves the drawer | Passed. |
| **D-09** | a first repayment is recorded in cash | Passed. |
| **D-10** | the customer portal shows the balance the records hold | Passed. |
| **D-11** | the loan is repaid in full and closes | Passed. The terminal status is `cleared`, which `lib/domain/loan.ts` describes as *"Fully repaid."* and gives no onward transition. The test expected `closed`; the test was wrong. |

### Scenario E — Membership
**Role** Secretary, then Owner, then the member · **10 passed**, 0 failed

A member is enrolled, pays the fee, saves, qualifies, borrows against those savings, repays, and sees the three member sections a client does not have.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **E-01** | registers the person who will become a member | Passed. |
| **E-02** | enrols them, takes the fee and opens the savings account | Passed. |
| **E-03** | records savings, enough to qualify for a member loan | Passed. Needed A-11 to set a one-month qualifying period: a qualifying month is a calendar month in which savings met the minimum, and no browser run can manufacture three. The rule was exercised, not bypassed — one month saved against one month required. |
| **E-04** | the eligibility panel says what this member may borrow | Passed. |
| **E-05** | a member loan is prepared against those savings | Passed. The draft carries **no** `membership_id`, which is the design: `approve_loan` freezes it, so an application cannot assert whose savings it is lent against. |
| **E-06** | a guarantor backs it, and it is submitted | Passed. |
| **E-07** | approves and disburses it | Passed, and now also asserts the membership being frozen onto the loan here, and the loan appearing in `member_loan_register` for the first time. |
| **E-08** | records a repayment against the member loan | Passed. |
| **E-09** | the member signs in and reaches their own portal | Passed. |
| **E-10** | the member portal carries the three sections a client does not | Passed. |

### Scenario F — Security and financial controls
**Role** Every role, and a deactivated one · **9 passed**, 0 failed

Nine refusals, each exercised rather than asserted: unauthorized approval, self-verification, double posting, overpayment, invalid amount, insufficient cash, cross-customer access, a deactivated session, and an authorized reversal that still balances.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **F-01** | an unauthorized role is refused an approval | Passed. |
| **F-02** | the officer who recorded capital cannot verify it | Passed. |
| **F-03** | a verified capital entry cannot be posted twice | Passed. |
| **F-04** | a repayment larger than the outstanding balance is refused | Passed. The overpayment never reaches the database: Continue is disabled and the screen names the true balance — asserted against `loan_balances`, not against a figure the test chose. |
| **F-05** | an invalid financial amount is refused, and the form keeps what was typed | Passed. |
| **F-06** | a cash payment is refused more than the drawer holds | Passed. |
| **F-07** | one customer cannot reach another customer’s records | Passed. |
| **F-08** | a deactivated staff account is denied | Passed. First implementation skipped itself looking for a register button; deactivation is the Status control on the staff member’s own page. Now proves a session the Manager **already held** stops working, then restores the account. |
| **F-09** | an authorized reversal reconciles, and the books still balance | Passed. First implementation skipped itself looking on the loan page; the panel is on the payment receipt. Now proves the row survives, the borrower owes the money again by exactly the amount reversed, and every entry still balances. |

### Scenario G — Financial reconciliation
**Role** Owner · **11 passed**, 0 failed

Every figure the business would be asked about, read from the authoritative records rather than from the screen that printed it.

| Test | Workflow | Actual outcome |
| --- | --- | --- |
| **G-01** | every journal entry balances on its own | Passed. |
| **G-02** | the trial balance balances | Passed. |
| **G-03** | the cash accounts hold what the journal says they hold | Passed. |
| **G-04** | the capital on the books is the capital that was verified | Passed. |
| **G-05** | loan receivables equal the principal the borrowers still owe | Passed. First run was **3,750 short**, and the books were right: `1200 Loans Receivable` holds principal only, interest reaching `4100` when received. Now asserts both halves — the control account agrees with the principal, and uncollected interest is **not** on the balance sheet. |
| **G-06** | principal and interest are accounted for separately | Passed. |
| **G-07** | membership fees are income and savings are a liability | Passed. |
| **G-08** | income and expenses are on the books and nothing is unexplained | Passed. |
| **G-09** | the General Ledger opens and every figure on it is a figure | Passed. |
| **G-10** | the audit history records who did each of these things | Passed. |
| **G-11** | the lifecycle produced the records it should have | Passed. |

### What making it run established

Seven of the ten corrections needed to get to green were corrections **to the tests**. In
every one of those cases the application refused something and was right to. They are
recorded here because each is a control a reader could mistake for a defect, and because
"the test was wrong" is only an acceptable answer when the reason is written down:

| Where | What was refused | Why the refusal is correct |
| --- | --- | --- |
| A-07 | Lending rules with a ceiling of 8,000,000 | The rules bind every product, and seeded products allow up to 20,000,000. A ceiling below a product's own maximum is incoherent. |
| D-04 | An undertaking with no acceptance ticked | *"The guarantor must accept the undertaking before it can be recorded."* A signature stored against terms nobody accepted is evidence of something that did not happen. |
| D-07 | Approval of a loan whose guarantor had no NIN | A guarantor the business cannot identify is not a guarantor it can enforce against. |
| E-05 | A draft naming its own membership | `approve_loan` freezes it. A draft that could name its own membership could name somebody else's savings. |
| F-04 | A repayment larger than the balance | Refused before the database, with the true balance named. A collector told only "too much" has to guess, and a guess at a closing payment is how a loan ends up short. |
| G-05 | — | `1200` holds principal only. Booking contractual interest as a receivable would record money the business has not earned, and report a profit on a loan the day it was written. |
| A-16 | A member loan on an inactive product | `ML` ships `inactive` because `interest_source = 'membership_policy'`. A business that could offer it earlier could write a member loan on terms nobody had chosen. |

Two scenarios first skipped themselves and were made to run, because **a skip is not
acceptance** and §1-F names both controls: F-08 (deactivation) and F-09 (reversal). The one
remaining skip, C-04, is a stack limitation with a separately certified alternative, not an
unexercised control.

## 6. Evidence

Screenshots and run artefacts are committed under
`docs/polytos-restructuring/evidence/`.

| Set | Contents |
| --- | --- |
| Phase 1 audit | Capital rejection, blank-form failure, provider rejection, Owner self-approval refusal, draft application dead end |
| Hotfix | Owner's contribution recorded by a Manager, borrowed capital with and without interest, register awaiting an independent verifier, general ledger and trial balance before and after verification, field-level refusal keeping every answer, verified entry offering no second posting |
| Phase 2 | 48 screenshots across desktop, tablet and mobile, plus four run logs — listed below |
| Phase 3 | 58 screenshots across desktop, tablet and mobile — `evidence/phase-3/` |
| Phase 8 | 16 screenshots — each mapped to the scenario it evidences in `PHASE-8-HANDOVER.md` §13 — plus the run logs for this phase's certification — `evidence/phase-8/`: the settings screen at three viewports, the fresh-installation screen, the monthly conventions side by side, the write-once refusal, the field-specific refusal that keeps what was typed, the five decisions set from one screen, and the approved loan keeping its terms through a rate change |
| Document storage | `evidence/document-storage/` — the browser run against the real `supabase/storage-api`, every test named with its result, plus the screenshots of an authorized upload, a retrieval, a refused file type and a refused cross-customer read |
| Opening business | `evidence/opening-business/` — `acceptance-run.log` (19 passed), `opening-state.log` (the installation proved empty before anything happened: 0 clients, 0 loans, 0 memberships, 0 journal entries, 0 savings accounts, 1 member of staff, the monthly convention unanswered) and 19 screenshots, one per step of the opening |
| Membership acceptance | `evidence/membership-acceptance/acceptance-gap-measurement.log` — the six measurements behind Q7, including a settings save made and rolled back to show what it does to the nine existing members |
| Integration trial | `evidence/integration-trial/` — `trial-merge-conflicts.log`, `trial-unit-integration.log`, `trial-database-suite.log`, `combined-migrations.log` and `new-projects-step-aside.log`, all from a disposable local worktree that was never pushed and has been removed |
| Phase 4 | 50 screenshots — each mapped to the scenario it evidences in `PHASE-4-HANDOVER.md` §9 — plus five run logs — `evidence/phase-4/`: `migration-fresh-database.log` (244 migrations into an empty database), `migration-upgrade-path.log` (the 243-migration baseline, then the Phase 4 migration alone, then re-applied), `database-suite.log` (all 18 vitest database projects), `financial-certification.log` (the 41-identity reconciliation), `browser-suite.log` (the whole browser regression, every test named with its result) |

### Phase 2, screenshot by screenshot

| File stem | What it shows | Viewports |
| --- | --- | --- |
| `p2-07-business-precondition-not-a-refusal` | A business precondition stated as business state, not as an authorization failure | desktop |
| `p2-07-draft-abandoned` | The same draft abandoned, recorded as withdrawn rather than rejected | desktop |
| `p2-07-draft-prepared` | A draft application the counter started from the form | desktop |
| `p2-08-no-approval-controls` | A pending application with no decision offered | desktop, tablet, mobile |
| `p2-09-user-administration-refused` | User administration refused, with the reason | desktop, tablet, mobile |
| `p2-10-audit-refused-with-reason` | The audit trail refused, naming the capability and who holds it | desktop, tablet, mobile |
| `p2-10-settings-readable-not-writable` | Settings readable from the counter — the registration fee is quoted from it — and not writable | desktop, tablet, mobile |
| `p2-11-customer-refused-staff-screens` | A borrower returned to their own account, not to the explanation page | desktop, tablet, mobile |
| `p2-11b-customer-portal` | The portal a borrower gets instead, working | desktop, tablet, mobile |
| `p2-12-customer-cannot-read-another-record` | A borrower reading another borrower’s record | desktop, tablet, mobile |
| `p2-13a-manager-unaffected` | The Manager’s own screens, untouched | desktop, tablet, mobile |
| `p2-13b-manager-still-decides` | The Manager still offered the loan decision | desktop, tablet, mobile |
| `p2-13d-owner-administration-intact` | Owner administration and the staff directory, intact | desktop, tablet, mobile |
| `p2-13f-staff-form-keeps-its-answers` | A refused staff account with every other answer still on the screen | desktop, tablet, mobile |
| `p2-14b-capital-registration-opens` | Capital registration still opening after this phase | desktop, tablet, mobile |
| `p2-14b-capital-validation-keeps-answers` | The hotfix’s field marking still marking, and still keeping the figures | desktop, tablet, mobile |
| `p2-15-navigation-reflects-capability` | The rail as the counter sees it, every entry of which opens | desktop, tablet, mobile |
| `p2-f6-client-registration-opens` | The registration screen the counter was bounced from, open | desktop, tablet, mobile |

Each file is `<stem>--<viewport>.png`, full page.

| Log | What it is |
| --- | --- |
| `evidence/phase-2/browser-suite.log` | the whole browser suite, every test named, with its result |
| `evidence/phase-2/database-suite.log` | the whole database suite, all eighteen vitest projects |
| `evidence/phase-2/migration-fresh-database.log` | 241 migrations replayed into an empty database, then the grants and function properties read back |
| `evidence/phase-2/migration-upgrade-path.log` | 236 migrations, a Secretary account seeded, the five Phase 2 migrations applied, and the account’s row hash compared before and after |

Committing these is acceptable **only** because every name, phone number and figure in the
harness is invented. No real customer appears in any of them. The harness’s own
`+25677210xxxx` range is reserved for exactly this.

---

## 7. The Phase 7-dependent scenarios — prepared, not executed

§2 of the accelerated acceptance order authorizes **preparing** these scenarios now and
completing them after the final Phase 7 integration, and forbids implementing the underlying
Phase 7 functionality here. Nothing in this section has been executed. Nothing in this
section may be marked verified until Phase 7 is certified, integrated and rerun.

**Why they cannot be executed on `polytos-integration` today.** Of the three Phase 7
registries, only **F16** is on this branch: `20261204160000_agency_provider_category_registry.sql`
creates `agency_provider_categories` and `agency_provider_category_revisions`, and the seven
seeded categories are rows with `is_system = true`. **F17** (`cash_account_kinds`,
`payment_channels`) and the §5 registration screens are still on `polytos-finance-agency` at
`f0aa6f7`, where two of the four CI gates are red — see `PHASE-7-INDEPENDENT-REVIEW.md`.

### What is prepared

`tests/e2e/specs/phase7-acceptance-fixtures.ts` — **data only**. It imports nothing from the
application and names no Phase 7 function, screen or table, which is why it compiles and
lints on this branch today. Every account code in it was verified against
`public.ledger_accounts` on an empty installation; F16's own
`agency_provider_category_accounts_guard()` refuses a category whose accounts do not exist,
are inactive, are not postable or are of the wrong type, so a fixture that invented a code
would be testing the guard by accident instead of testing the scenario.

Two fixture choices are deliberate and should survive review:

- **`NEW_CATEGORY` admits `payment` only.** A category admitting all four directions would
  prove nothing about `allowed_directions` as a *restriction*.
- **`NEW_CASH_KIND` is a new kind, not `airtel_money`.** A channel pointed at an existing
  wallet's account would reconcile perfectly while being wrong: one wallet's float would
  stand for another's, and the first reconciliation against the operator's own statement
  would be the discovery.

### The scenarios

| ID | Role | Workflow | Expected outcome | Depends on | Fixture |
| --- | --- | --- | --- | --- | --- |
| **P7X-01** | Owner | Register a provider category the seeded seven do not cover | The category is stored, appears for new providers, and a revision row records who created it and why | F16 registration screen | `NEW_CATEGORY` |
| **P7X-02** | Owner | Register a category whose commission account is a lending account | **Refused.** `income_account_code ~ '^45[0-9]{2}$'` rejects `4100 Interest Income`. A category that could point a commission at the lending book would misstate both | F16 constraint | `CATEGORY_WITH_A_LENDING_ACCOUNT` |
| **P7X-03** | Owner, then Manager | Register a provider against the newly created category | The provider is registrable and usable, not merely storable. A category nobody can register against is a row, not a feature | F16 + §5 screen | `PROVIDER_ON_A_NEW_CATEGORY` |
| **P7X-04** | Manager, then Owner | Register a previously unknown **banking** provider, then approve its terms | Registered provisional and inactive by the Manager; approved by the Owner. The Manager cannot approve their own registration (SD001) | §5 screen, `agency:provider_approval` | `NEW_BANK` |
| **P7X-05** | Manager, then Owner | Register a previously unknown **Mobile Money** provider | The same, in the `mobile_money` module, and it appears in that module's screens and in no other | §5 screen | `NEW_WALLET` |
| **P7X-06** | Owner | Give one provider two accounts with different thresholds | Both lines post independently; the low-balance warning fires on the tight line while the other stays quiet. A single shared threshold would make the two indistinguishable | §5 + float facility | `PROVIDER_ACCOUNTS` |
| **P7X-07** | Owner | Register a new cash account kind | The kind is stored and a branch cash account is created for it. Asserted by name, not by code: the application assigns `1060-BR…` and a fixture naming a code would assert a numbering scheme | **F17** `cash_account_kinds` | `NEW_CASH_KIND` |
| **P7X-08** | Owner | Register a payment channel onto that kind | The channel is offered for repayments and savings and resolves to the new account | **F17** `payment_channels` | `NEW_CHANNEL` |
| **P7X-09** | Secretary | Take a loan repayment through the new channel | The money reaches the new cash account **and no other**, and the trial balance still balances. This is the case that would break if a channel were still a `CHECK` | F17 + posting engine | `NEW_CHANNEL` |
| **P7X-10** | Owner | Configure three transaction services with their own limits, and the five requirements of the **QA-D3 revised scope** | **Scope clarified by the client, 7 December 2026 — the original requirement is not withdrawn.** As written this row asked that *"each service carries its own fee, commission and limits"*. Execution confirmed the register holds the **limits alone** (`agency_transaction_types` has `max_single_transaction` and `requires_approval_above` and no price column): recorded as **QA-D3**, low severity, specification gap. The client has **deferred the per-service tariff** — it is a schema change plus a counter change — and approved these five in its place: **(1)** manually entered transaction fees; **(2)** correct configured provider commission terms; **(3)** authorized commission exceptions; **(4)** configurable service-specific limits; **(5)** accurate historical accounting. The withdrawal cap stays well below the deposit cap, so a limit that is the service's and not the provider's can still be told apart | Configurable services | `PROVIDER_SERVICES` |
| **P7X-11** | Secretary | Attempt a transaction outside a service's limits | **Refused**, naming the limit that was exceeded and which service set it | Configurable services | `PROVIDER_SERVICES` |
| **P7X-12** | Owner | Top up a provider's float | Float rises by the exact amount; the journal moves cash to the float asset; no income is recognised on a top-up | Float operations | `MONEY.floatTopUp` |
| **P7X-13** | Secretary | Trade against the float until it is low | Float falls transaction by transaction; the low-balance warning appears at the threshold, not before | Float operations | `PROVIDER_ACCOUNTS` |
| **P7X-14** | Secretary | Attempt a withdrawal larger than the till holds | **Refused.** The same control Phase 10 F-06 proves for the lending drawer, on the agency till | Float operations | `MONEY.overdrawnWithdrawal` |
| **P7X-15** | Owner | Verify the commission earned on a day's trading | 750,000 × 90 bps = **6,750**, credited to the category's own 4500-series account and to no other. Chosen so a reader can check it without a calculator | Commissions | `MONEY` |
| **P7X-16** | Owner | Record a settlement with the provider | The payable is discharged by the settled amount; commission retained is not settled away; the entry balances | Settlements | `MONEY.settlementAmount` |
| **P7X-17** | Owner | Reconcile the agency position | Float, payable, commission income and the till all agree with the authoritative records, as Scenario G does for lending | Reconciliation | `MONEY` |
| **P7X-18** | Owner | Retire a provider that has traded | **Retirement is not deletion.** Every transaction posted against it survives, it still appears in reports covering the period it traded in, and no new transaction can be recorded against it | Provider retirement | `RETIREMENT_REASON` |
| **P7X-19** | Owner | Attempt to retire a provider with an outstanding payable | **Refused**, or permitted only with the payable stated. A provider retired while the business still owed it money would hide a liability | Provider retirement | — |
| **P7X-20** | Owner | Revise a `is_system = true` seeded category's module | Either refused, or recorded in `agency_provider_category_revisions` with before and after. What must not happen is the module changing out from under a posted transaction with no audit trail | F16 | — |
| **P7X-21** | Manager | Attempt to create a category | **Refused.** Category creation is `agency:providers`, the Owner's alone; the Manager's `agency:provider_registration` does not reach it | F16 + permissions | `NEW_CATEGORY` |
| **P7X-22** | Manager | Attempt to create a payment channel | **Refused.** Channel creation is `finance:settings`, the Owner's alone | F17 + permissions | `NEW_CHANNEL` |
| **P7X-23** | Owner | Confirm the nine seeded provisional providers are untouched | All nine still present, still `is_provisional = true, is_active = false`. Phase 7 §6 requires that the system work with none of them active and that none be deleted | F16 seed | — |
| **P7X-24** | Owner | Deactivate a category that providers already use | Existing providers keep working; the category stops being offered for new ones. A category that disappeared would orphan live providers | F16 | `NEW_CATEGORY` |

### One scenario that is not Phase 7's, and must be fixed before it runs

**P7X-25 — the money page decides its module by a category code literal.**

`app/(app)/agency/money/[providerCode]/page.tsx` decides which module a provider belongs to
by comparing its category **code** against literals, in three places. F16 made the module a
column — `agency_provider_categories.agency_module` — precisely so that a new category could
choose its module. A category registered by P7X-01 will therefore render on the wrong
module's money page, or on neither.

This is a **confirmed latent defect on the already-certified integration head**, recorded in
`PHASE-7-INDEPENDENT-REVIEW.md` §6 and deliberately not corrected: the file is on F16's
excluded surface, and §11 forbids modifying `polytos-finance-agency` or pre-empting Phase 7.
It is listed here so that the final integration cannot close without it, and so that whoever
runs P7X-01 is not surprised by it.

### The withdrawal fee at the counter — decision OD-5, added 7 December 2026

Five scenarios of Track C's own, beyond the twenty-five. §3 of the QA order asked for
independent acceptance of the approved withdrawal fee mode interface, to be prepared
first and run once the correction landed. It landed in `d05539f` and is in the release
candidate, so these were run against it.

They are **browser** acceptance. `tests/db/withdrawal-fee-modes.acceptance.test.ts`
asserts the same seven requirements against the posting function itself, and shares no
fixture with Track B's own suites, so a pass on both sides is a genuine cross-check and
not one measurement counted twice.

| ID | Role | Workflow | Expected outcome |
| --- | --- | --- | --- |
| **QA-F1** | Secretary, then Owner | A withdrawal whose fee is **deducted from the payout** | **One** movement of cash, and it is the net: the customer receives the amount less the fee. The fee is still recognised as income |
| **QA-F2** | Secretary, then Owner | The same withdrawal with the fee **collected separately** | **Two** movements of cash on the same account in opposite directions: the customer receives the whole amount and hands the fee back. Same fee income, same net drawer, different movements — which is the whole of OD-5, because the day's physical count reconciles against the movements and not the net |
| **QA-F3** | Secretary, then Owner | A withdrawal with **no fee** | One movement of cash for the whole amount, and **no** fee income recognised. A waived fee is not a discount recorded as income |
| **QA-F4** | Secretary | Read the fee control itself | It offers exactly three choices — no fee, and the two approved modes — and a **deposit** offers no mode at all, because a deposit's fee is always over and above the amount. An invalid mode is unreachable from the screen, which is a stronger answer than refusing one |
| **QA-F5** | Manager | **Reverse** a separately collected fee | The contra entry mirrors the original line for line: the payout returns to the drawer, the fee leaves it again, the float is given back and the fee income is debited. The whole book still reconciles |

### Status of this section

| | |
| --- | --- |
| Scenarios defined | 25 (§7) + 3 (§6 inspections) + 5 (OD-5 at the counter) |
| Fixtures prepared and compiling | Yes — `tests/e2e/specs/phase7-acceptance-fixtures.ts` |
| Specs implemented | **Yes** — `tests/e2e/specs/phase7-acceptance.write.spec.ts`, gated behind `E2E_P7X=1` |
| Executed | **Yes.** See `QA-HANDOVER.md` §2 for the exact commits and results |
| Blocked by | Nothing. The interfaces they drive are in the release candidate |

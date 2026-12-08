# POLYTOS — Phase 7 formal certification

**Declared** 8 December 2026 · **Declared by** the release coordinator (Claude 4, session
`session_017dYYuUgNihoXgS12i5tcFf`) · **Certified application commit**
`7db8b2db9c8a4f971f927f4673cedb963302c0d0` · **Documentation checkpoint**
`db35a70b614108ec6a82eac6d73511887fb53fb0`

This document closes the one item that condition 1 of `RELEASE-READINESS-CHECKLIST.md` had
been holding open since the final integration: Phase 7 was merged, evidenced and gated, but
**nobody had ever formally declared it certified**. That declaration is made here, and its
basis is stated before its conclusion so that a reader can weigh one against the other.

---

## 1. Who is declaring this, and on what basis

This needs saying plainly, because the authority behind a certification is part of the
certification.

**This session did not write Phase 7's code.** Phase 7 — the Agency and Mobile Money work, F16
and F17, and the withdrawal fee correction — was built by an earlier session on
`claude/polytos-phase-7-withdrawal-fee-ukho72`. That session reached its limit without issuing
a certification, and it cannot be asked to. A later session cannot inherit authorship, and this
one does not claim it: nothing below is signed as *"the developer attests to work it
performed"*.

**What this declaration rests on instead** is the evidence in the repository, re-verified by
this session where it was cheap to re-verify, plus an acceptance execution performed by a third
party that had no hand in building or integrating the work:

| Basis | What it is |
| --- | --- |
| **Four CI gates, twice** | Run `47996216171` on `7db8b2d` and run `48003368219` on `db35a70`. Four of four on each. Both `head_sha` values were read back from the Actions API by this session rather than copied from a document |
| **Code identity of the two commits** | `git diff --name-only 7db8b2d db35a70` returns 82 files, **79 under `docs/` and 3 under `work/`**, and nothing under `app/`, `lib/`, `components/`, `supabase/`, `tests/`, `scripts/`, `config/` or `types/`. Verified by this session. So the gates on `7db8b2d` certify the same software the checkpoint documents |
| **An independent acceptance execution** | `P7X-INDEPENDENT-ACCEPTANCE-CERTIFICATION.md`, by Claude 3, in a container that performed no part of the integration, against `7db8b2d`, on 8 December 07:05–07:31 UTC. Its verdict is **software GO**. §3 below records its results |
| **The integrated evidence** | `FINAL-INTEGRATION-HANDOVER.md`, `PHASE-7-HANDOVER.md`, `PHASE-7-INDEPENDENT-REVIEW.md`, `PHASE-7-ACCEPTANCE-DECISIONS.md` and the acceptance matrix |

A reader who regards a certification as valid only when issued by the author of the work should
treat this as what it is: an **acceptance** of Phase 7 on independently executed evidence,
recorded by the party responsible for the release. That is a weaker claim than self-attestation
in one respect and a stronger one in another, and the difference is left visible rather than
smoothed over.

---

## 2. The declaration

> # PHASE 7 IS CERTIFIED
>
> **Phase 7 is certified on `7db8b2db9c8a4f971f927f4673cedb963302c0d0`**, subject to the scope
> exclusions in §4, which were the client's own decisions and are not defects.
>
> The certification covers the **software**: the Agency and Mobile Money capability, F16 and
> F17, the withdrawal fee mode correction, and the business-date correction that Phase 7's
> verification exposed. It is supported by four green CI gates on the certified commit, by an
> independent acceptance execution that returned GO, and by the integrated evidence listed in §1.
>
> **It does not certify the deployment, and it does not declare production readiness.** Those
> are separate questions, they are answered NO-GO and *not declared* respectively, and §11 of
> the client's order forbids the second. See `RELEASE-READINESS-CHECKLIST.md` conditions 9, 11
> and 12.
>
> **No skipped test is counted as a pass anywhere in this document**, and §3 states the
> scenario counts separately from the invocation totals for exactly that reason.

---

## 3. Claude 3's independent final acceptance results

Recorded as Claude 3 measured and reported them. Each line below was checked against
`P7X-INDEPENDENT-ACCEPTANCE-CERTIFICATION.md` by this session before being written here; none
is quoted from a summary.

| Result | What was run | Outcome |
| --- | --- | --- |
| **P7X acceptance** | `E2E_P7X=1`, the full suite, independently executed for the first time | **43 of 43**, which is **7 shared sign-in steps + 36 P7X scenarios**. The 36 is the scenario count; the 43 is the Playwright invocation total |
| **QA-D7** | The two red browser tests from the earlier candidate `9f3e9f2`, and the vacuity question QA-D7 itself raised | **Closed.** Both pass, both passes shown **non-vacuous**, and the cross-branch control proven twice |
| **QA-D8** | An independent sweep for session-date expressions, read out of a live database | **Closed.** The same objects found from the opposite direction; the application layer clean, which bounds the defect to the schema |
| **QA-D9** | The corrected database tests, checked for assertions weakened in the course of correcting them | **Closed.** No assertion, amount or count changed |
| **Timezone boundary** | `tests/db/business-date-boundary.test.ts`, both sides of the boundary | **35 of 35.** A business-today date accepted, a business-tomorrow date refused |
| **Database suite under the reproduced discrepancy** | Every database project, inside the reproduced window | **2,920 of 2,920**, 0 failed — 23 projects, 116 files. The identical total at plain UTC, which is the property the defect had taken away |
| **Both withdrawal fee modes** | Browser and database layers | **Verified at both layers** — 14 browser and 12 database |
| **Financial reconciliation** | `npm run certify:financial`, plus a trial balance, the accounting equation and five control ties **recomputed independently** rather than taken from the project's script | **46 identities: 44 pass, 2 explained, 0 vacuous, 0 failures** |
| **Real document storage** | `--project=document-storage` against the real `supabase/storage-api:v1.28.3` | **23 of 23**, which is **7 setup + 16 document-storage tests**, bytes verified |
| **Software verdict** | — | **GO** on `7db8b2d` |
| **Deployment verdict** | — | **NO-GO** — conditions 9, 11 and 12 |
| **Production readiness** | — | **Not declared.** Production was never contacted |

### Two counting conventions, stated so that neither figure looks wrong

A Playwright invocation of either project also runs the shared `setup` project's **7** sign-in
steps. So **43 = 7 + 36** and **23 = 7 + 16**, which is why CI's skip list shows 36 and 16 for
the same suites. Both figures are correct; they count different things. The honest scenario
counts are **36** and **16**, and they are the ones to quote when the question is how much was
exercised.

### What the independent run does not cover

Recorded because a certification that lists only its strengths is not evidence.

- **PostgreSQL 16.15**, where CI's security release rehearsal runs **17**. Claude 3's §3 says so
  itself. The gate on 17 is the evidence for 17; the independent run is not.
- **Neither green gate run falls inside 21:00–24:00 UTC.** Both ran in the morning. A green gate
  is therefore *not* evidence that the timezone window is fixed, and §12b of the handover warned
  of this in advance. The window evidence is the 2,920/2,920 pair and the 35-test boundary suite
  that fails 15 of 35 with the migration held out — deliberately not a CI result.
- **194 tests are skipped in the browser gate** and none of them is counted as a pass here or
  anywhere. They were 194 in the red runs too. `opening-business` (19) and `fresh-install` (12)
  were run on installations of their own; `document-storage` (16 + 7) was run by Claude 3 against
  a real object store; the rest are structural exclusions by viewport or guard.
- **Production.** Not contacted by any party at any point.

---

## 4. The scope exclusions this certification is subject to

These are the client's own decisions, recorded in `PHASE-7-ACCEPTANCE-DECISIONS.md` §1. They are
**instructions not to build**, and a later reader finding these things absent should find the
reason here rather than infer an oversight.

| # | Exclusion | Status |
| --- | --- | --- |
| 1 | **Per-service tariff architecture is deferred** — manually entered customer fees, configurable provider commission terms, service-specific limits and authorized commission exceptions. This is QA-D3 | Deferred by the client. Nothing built. Deferred means *not before delivery*, not rejected |
| 2 | **The withdrawal fee mode correction is approved** | Built, corrected and independently verified at two layers |
| 3 | **The `settles_agency_transactions` configuration change is deferred.** `assert_agency_settlement_account()` and its five pickers are untouched; no eligible funding account is widened | Deferred by the client. Widening it is a control change |
| 4 | **The stray remote branch is not deleted before final delivery** | Not deleted. Nothing depends on it |

### Two findings recorded and deliberately not corrected

Both are excluded by §1 of the order, which excludes broad redesign. They are **recorded, not
hidden**, and the client accepting them in writing is what closes condition 10's remainder.

- **The low-balance settings form** still labels two fields *"MTN Mobile Money below"* and
  *"Airtel Money below"*, which a business using neither network still sees. Those four fields
  map to four `finance_settings` columns, so making the section register-driven is a redesign of
  a write-once settings area.
- **SQLSTATE `23514` reached the officer as** *"The loan does not satisfy the rules configured
  for it."* The cause is gone, so the sentence no longer appears for this reason, but rewriting
  that mapping would change what every check constraint in the schema says to every user.

---

## 5. What changes, and what does not, because of this declaration

| | |
| --- | --- |
| **Condition 1** of the readiness checklist | Moves from *"satisfied in substance — one declaration was never made"* to **satisfied** |
| The condition count | **9 satisfied / 1 qualified / 2 not satisfied**, from 8 / 2 / 2 |
| The software | **Unchanged.** Not one line moved for this declaration. It records a judgement about evidence that already existed |
| The deployment verdict | **Unchanged: NO-GO.** Conditions 9, 11 and 12 are untouched by this and remain the client's |
| The critical path | **Unchanged.** It ran through the recovery point and the production read before this declaration and it still does |

**This declaration does not make a release safer.** It removes a documentation gap that would
have been embarrassing to deliver, and nothing more. The three things that stand between a
certified build and a safe release are in §7 of the readiness checklist, and all three are the
client's.

# The loan screen, rebuilt as six pages

**Status:** released.
**Scope:** `/loans/<id>` and everything that was reachable from it.

---

## 1. What was wrong

There were two screens for one loan.

`/loans/<id>` read a loan back: eleven stacked sections — terms, calculation,
membership, balance, collection position, payments, schedule, borrower
snapshot, guarantors, documents, security, recovery, corrections, agreed
total, lifecycle — with a jump-nav over them that looked like tabs and was a
list of anchors. `/loans/<id>/application` collected the same loan: the
product's own questions, the guarantors, the documents, a review.

Because a guarantor, a document and a product question all exist in both acts,
each of the three was built twice. Two guarantor lists, with different
wording and different rules about what could be changed. Two document panels.
Two accounts of what was still outstanding. A member of staff who found a gap
on one screen had to work out that the control for it lived on the other, and
the Phase 1 audit recorded that as **F8**.

Three further consequences, each found in use:

- **Everyone paid for everything.** An approver reading an application's terms
  waited on the collections history, the collateral register and the recovery
  log — all empty, on a loan whose money had not moved.
- **The figures before approval were wrong, not absent.** `approve_loan` is
  what writes `total_interest` and `total_expected_repayment`, so an
  application carries zero in both. The screen printed them. On LN260050 the
  approver was shown **Total repayable UGX 0** above a principal of 434,790.
- **There was no answer to "what will they actually pay?"** A collection
  schedule exists only from disbursement, so the daily figure a borrower is
  quoted at the counter was worked out on paper.

---

## 2. What it is now

A layout and six pages. Each tab is its own address, fetches only what it
shows, and both reads and collects.

| Tab | Address | What it answers |
| --- | --- | --- |
| Overview | `/loans/<id>` | The terms, the collections they imply, and the next act |
| Payments | `/loans/<id>/payments` | Balance, collection position, schedule, what has been received |
| Guarantors | `/loans/<id>/guarantors` | Who stands behind it, and the borrower as recorded |
| Documents | `/loans/<id>/documents` | Identity on file, and what was filed with the application |
| Security | `/loans/<id>/security` | Collateral, the guarantees' exposure, recovery |
| History | `/loans/<id>/history` | Milestones, corrections, the audit trail |

`/loans/<id>/application` is a 308 redirect onto the loan. Addresses that
were handed out stay honoured; there is simply nothing left for that one to
show.

The shell carries only what is true of the loan wherever the reader is
standing: who it is and what state it is in, the banners that change what
every figure on every tab *means* — a withdrawn agreement owes nothing, a
cancelled one was refused or abandoned — and the way between the tabs.

### The Overview

Built to the reference design:

- **Agreed loan terms** — principal, interest and the total repayable, the
  last set apart because it is the one figure quoted to the borrower; then the
  rate, the term and the repayment frequency.
- **Repayment schedule preview** — the collections a month at a time, with the
  standard installment stated above them and a control to move between
  months. A daily three-month loan is ninety rows; the month is the unit the
  contract is written in and the unit a borrower thinks in.
- **Monthly breakdown** — the contractual months, unchanged.
- **Approval readiness** — four lines in a right-hand rail: application
  complete, guarantor verified, consent recorded, and security, which is
  optional on most products and is now *said* to be rather than omitted.
- **The decision** — approve, return for correction, reject; or submit, on a
  draft; or disburse, once approved. A draft's cancellation is named for what
  it is, *Cancel this draft application*: abandoning your own typing is not
  withdrawing a loan the business has acted on, and decision D1 split the
  capability for exactly that reason.
- **The product's own questions** — employment, for a salary product; the
  business, for a business one. The form itself while the terms are still
  editable and the reader may work on a draft, the answers read back
  afterwards. It is one component either way, so an application started
  without them is completed here rather than registered again.

### What the figures are before approval

Computed, by `public.calculate_loan_breakdown` — the function `approve_loan`
itself will use — and labelled as the calculation rather than as the contract.
The collections come from `generateRepaymentSchedule`, the same engine
`generate_loan_schedule` mirrors, anchored on the *proposed* disbursement date
and saying so. From approval the stored figures take over and neither is
consulted again.

Where the cadence or the intended date is unknown the preview is **absent, not
guessed**: a plausible wrong schedule is worse than none, and the page says
which of the two is missing.

---

## 3. Documents

The Documents tab carries both halves of "do we know who these people are?":

- **Identity on file** — the borrower and every guarantor, each with their
  photograph, whether identification is recorded, and a link to the ID
  document for a reader who holds `clients:view_nin`.
- **Filed with this application** — the payslips, licences and statements,
  each now with an **Open** control.

That control is new, and its absence was the gap: `signedLoanDocumentUrl`
existed and nothing called it, so a document could be filed and never read
back.

Nothing here is a durable address. Photographs render from a signed URL minted
for that render and valid for sixty seconds; attachments open through
`/loans/<id>/attachment/<documentId>`, which mints one per request and
redirects. A permanent URL is a credential: once it exists, anyone it is
forwarded to can read the document indefinitely, with no record and no way to
revoke it. The route is behind `loans:view`, the row is read as the caller, and
the storage policy is asked again when the URL is signed — a document that is
not this caller's to read gets the same 404 as one that does not exist.

---

## 4. What was deleted

- `components/loans/loan-application-actions.tsx`
- `components/loans/loan-application-blockers.tsx`
- `components/loans/loan-application-review.tsx`

These were the second screen's half of the duplication. The work they did —
naming what is outstanding and what to do about it — is now the readiness
panel, which is four lines instead of sixteen and carries the database's own
refusal code on the element that acts on it.

---

## 5. What was deliberately not changed

- **No approval rule moved.** `validate_loan_for_approval` is untouched. The
  readiness panel is a reading of what it returns, and a unit test holds the
  mapping exhaustive over the seventeen codes.
- **No stored figure is recomputed.** A loan past approval reports its stored
  breakdown, verified by `assertLoanInvariants` before it is shown, and a
  corrupt one announces itself rather than rendering as a plausible table.
- **No capability was widened.** Each tab asks for what it shows, and every
  absence on every tab is a policy answering rather than a conditional in a
  page.
- **The guarantor rules are the database's.** Who stands behind an application
  freezes at submission; a guarantor's own file and an unsigned undertaking do
  not. That distinction is LN260050's, and the pages read it off the loan's
  status rather than restating it.

---

## 6. Cost

Measured by building twice on one tree.

|  | Total, gzipped | Chunks |
| --- | --- | --- |
| One loan route (`origin/main`) | 900 KB | 139 |
| Six loan routes | 914 KB | 142 |

Fourteen kilobytes, no new dependency, and the largest chunk unchanged at
71.5 KB. The total grew because the code was *split*: one route chunk held
the collateral panel, the recovery panel, the payment register, the
delinquency panel and the guarantee panel together, and six hold them apart,
so what they share is counted more than once. The figure the ceiling in
`tests/integration/bundle.test.ts` guards is the sum over every chunk — the
one measure a split makes worse. What a *page* downloads, which
`tests/e2e/specs/performance.spec.ts` measures, is what it makes better.

Three of the new components ship nothing to the browser at all:
`ApprovalReadiness`, `LoanTermsCard` and the identity gallery are Server
Components. The two that do are `LoanTabs` — six links and a `usePathname` —
and `RepaymentPreview`, a month picker over the shared `DataTable`.

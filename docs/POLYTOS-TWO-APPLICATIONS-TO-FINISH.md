# Two applications to finish — a note for the Manager or the Owner

Borrowers and guarantors are identified here by client number, loan number and
what each record holds, never by name: this repository is public. The names are
on your screens.

**Prepared:** 2026-12-18, after the guarantor release was applied to production.
**Who can do this:** the Manager or the Owner/Administrator. The Secretary or
Treasurer cannot, and should not be asked to.
**How long:** about five minutes for the first, and one visit from a guarantor
for the second.

> **Before you start.** Both screens this note uses — the identification field
> on a guarantor's record, and **Guarantors → Possible Duplicates** — are
> deployed: Vercel reported the release live at 17:14 UTC on 18 December. Open
> the site the way you normally do. If you cannot see "Possible Duplicates" in
> the Guarantors section of the menu, sign out and in again first; if it is
> still missing, your role may not hold the capability — it is the Manager's
> and the Owner's — and the Owner can check that on the Users screen.

---

## 1. `LN260050` — borrower `CL26049` — one merge

### What is wrong

The application has sat awaiting approval since 17 December. The approval check
reports one thing: **the guarantor has no National Identification Number on
file.**

That is true of the record the loan names, and only of that record. The same
person is in the directory twice:

| Registered | What the record holds | On a loan? |
|---|---|---|
| 17 Dec, 22:14 | relationship, telephone, occupation, location, **signed undertaking** — and no identification number | stands behind `LN260050` |
| 17 Dec, 23:05 | **identification number**, **photograph**, and the borrower's own association | stands behind nothing |

The second record was made because the first could not be corrected. That is
fixed now, and the two records can be made one.

### What to do

1. Open **Guarantors → Possible Duplicates**.
2. You will see one pair, matched on the name. Open each record in turn and
   satisfy yourself that it is the same person. **Do not take the screen's word
   for it** — it matches on names, and two brothers look alike to any matcher.
3. Press **Keep this record** on the record registered at **23:05** — the one
   with the identification number and the photograph. This is the record every
   loan this person guarantees will name from then on.
4. Press **Review and confirm**, read what will move, and write why these are
   one person — what you checked: the identification document, the telephone,
   what the borrower told you. It is recorded permanently against both records.
5. Press **Merge**.

### What happens, and what does not

* The signed undertaking moves with the guarantor. **It is not re-taken and the
  guarantor does not need to come in.**
* The identification number and the photograph end up on the record that
  survives.
* The other record is archived — kept, readable, marked as merged. Nothing is
  deleted.
* **The loan is not touched.** No figure on it changes. The approval check
  simply stops reporting the missing number, because the record the loan names
  now holds one.
* The merge cannot be undone, which is why step 2 is a real step.

### Then

Open `LN260050`. The blocker should be gone and the loan ready for your
decision. Check the figures on the agreed-terms card before you approve:
principal 434,790, agreed total repayment 500,009, one month, collected daily.
The card now also shows the interest and the total repayable **calculated from
those terms** — that is new, and it is what you are approving against. If the
calculated total and the agreed total disagree by more than the business's
tolerance, stop and ask why before approving.

### If the merge refuses

It will say which of these it is, and each one is a real answer, not a fault:

* **"different National Identification Numbers"** — the two records are not one
  person, or one of the numbers is wrong. Correct the number on its own record
  first.
* **"both records stand behind …"** — not the case here, but if it ever is:
  remove one of the two from that application first.
* **"You registered …"** — you are the officer who created the duplicate. A
  different Manager or the Owner has to check the two files and do it. That is
  deliberate.

---

## 2. `LN260001` — borrower `CL26001` — one guarantor, already on their register

### What is wrong

The application has awaited approval since 10 December. The approval check
reports: **not enough guarantors** — it has none attached, and the business
requires one.

The borrower is not missing a guarantor. They have one, registered against
their own record on **11 December**, with an identification number on file,
standing behind no loan. She was never attached to this application, because at
the time the application screen could not see the borrower's own register.

Nothing has to be invented and nobody has to be registered again.

### What to do

This one needs the guarantor present, because it needs her signature.

1. Open `LN260001` and return it to **draft**. (Attaching a guarantor is
   draft-only: an application that has left draft is frozen on purpose, so that
   nobody is added to a decision already in front of an approver.)
2. On the application, in the guarantors section, choose the guarantor from the
   borrower's own register — the one registered on 11 December. Do **not** use
   "Add a guarantor", which registers a new person and would make a third
   record of somebody already on file.
3. Take her undertaking, with her present, as you would for any new
   application. Her card will say what is still missing until it is signed.
4. Submit the application again.

### Then

Open `LN260001`. Its agreed total repayment has never been recorded — the
agreed-terms card will show the total **calculated** from the principal of
100,000 over one month, collected daily. Read that figure against what the
borrower was told before you approve. If they disagree, the terms need
correcting, not approving.

---

## 3. What you no longer have to do

These are the two applications that were stuck. Both are repaired from records
the business already holds. For the future, the things that caused this are
gone:

* **A Secretary or Treasurer can now record a guarantor's identification
  number**, at registration and afterwards. They still cannot read one back —
  on an existing record the field is blank and says so, and leaving it blank
  keeps what is there. If somebody tells you a number would not save, that is
  now reported as a failure rather than as a success, and it names what to do.
* **Nobody needs to register a person twice to fix a detail.** If it happens
  anyway, the pair appears on Possible Duplicates and can be merged.
* **Each guarantor's card on an application names exactly what that guarantor is
  missing** — and lets it be completed while the application is awaiting your
  decision, without returning it to draft.
* **An approver is no longer shown "Total interest UGX 0".** The figures are
  calculated from the agreed terms until approval writes them to the record.
